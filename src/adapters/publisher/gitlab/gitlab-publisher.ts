/**
 * `GitLabPublisher` — idempotent phase-2 `Publisher`. Writes one updatable summary
 * note and one discussion per finding (inline when `resolvePosition` yields a
 * diff anchor). After a real review, sets or clears the bot's GitLab Approve as
 * a consultative signal for the team lead. Markers in HTML comments
 * survive Markdown rendering and drive dedup across re-runs
 * (docs/04-architecture/review-pipeline.md §6).
 */
import type { Finding, ReviewResult } from '../../../contracts/worker/index.ts';
import { SUMMARY_MARKER, findingMarker } from '../../../core/chatops/index.ts';
import type { JobKey } from '../../../core/domain/index.ts';
import { orderFindings } from '../../../core/findings/index.ts';
import { findingFingerprint } from '../../../core/idempotency/index.ts';
import type { ReviewLocale } from '../../../core/policy/index.ts';
import type {
  IgnoreStore,
  InlinePosition,
  MrDiscussion,
  PublishInput,
  Publisher,
  Translator,
  VcsWriter,
} from '../../../core/ports/index.ts';
import { ackMarker, isPresenceAck, presenceKindOf } from '../../../core/presence/index.ts';
import { isUnavailableReview } from '../../../core/unavailable-review.ts';
import { I18nTranslator } from '../../i18n/index.ts';
import { fingerprintFromDiscussion } from './fingerprint-from-discussion.ts';
import { formatSeverityTally } from './format-severity-tally.ts';

export interface GitLabPublisherLogger {
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}

export interface GitLabPublisherOptions {
  writer: VcsWriter;
  ignoreStore?: IgnoreStore;
  logger?: GitLabPublisherLogger;
  /**
   * Resolve a diff anchor for an inline discussion. May be async (e.g. needs to
   * fetch MR diff refs). Return `undefined` to post a general (non-inline) note.
   */
  resolvePosition?: (
    job: JobKey,
    finding: Finding,
  ) => InlinePosition | undefined | Promise<InlinePosition | undefined>;
  /** Project policy locale. Missing resolver means Russian. */
  localeFor?: (projectId: string) => ReviewLocale;
  /** Publisher chrome. Defaults to the i18next catalogs. */
  translator?: Translator;
}

/** Idempotent GitLab MR publisher backed by {@link VcsWriter}. */
export class GitLabPublisher implements Publisher {
  readonly #writer: VcsWriter;
  readonly #ignoreStore: IgnoreStore | undefined;
  readonly #logger: GitLabPublisherLogger | undefined;
  readonly #resolvePosition: GitLabPublisherOptions['resolvePosition'];
  readonly #localeFor: GitLabPublisherOptions['localeFor'];
  readonly #translator: Translator;

  constructor(options: GitLabPublisherOptions) {
    this.#writer = options.writer;
    this.#ignoreStore = options.ignoreStore;
    this.#logger = options.logger;
    this.#resolvePosition = options.resolvePosition;
    this.#localeFor = options.localeFor;
    this.#translator = options.translator ?? new I18nTranslator();
  }

  async publish(input: PublishInput): Promise<void> {
    const { job, result } = input;
    const { projectId, mrIid } = job;
    const locale = this.#localeFor?.(projectId) ?? 'ru';

    const muted = !this.#ignoreStore
      ? new Set<string>()
      : await this.#ignoreStore.ignored(projectId, mrIid);

    const activeFindings = orderFindings(
      result.findings.filter((finding) => !muted.has(findingFingerprint(finding))),
    );
    const activeFingerprints = new Set(activeFindings.map((f) => findingFingerprint(f)));

    const summaryUpdated = await this.#publishSummary(
      job,
      result,
      activeFindings,
      input.freshSummary === true,
      locale,
    );

    const discussions = await this.#writer.listDiscussions(projectId, mrIid);
    const existingByFingerprint = new Map<string, MrDiscussion>();
    for (const discussion of discussions) {
      const fp = fingerprintFromDiscussion(discussion);

      if (fp !== undefined && !existingByFingerprint.has(fp))
        existingByFingerprint.set(fp, discussion);
    }

    let discussionsCreated = 0;
    for (const finding of activeFindings) {
      const fp = findingFingerprint(finding);

      if (existingByFingerprint.has(fp))
        continue;

      const body = buildFindingBody(finding, fp, locale, this.#translator);
      const position = await this.#resolvePosition?.(job, finding);

      if (position)
        try {
          await this.#writer.createDiscussion(projectId, mrIid, body, position);
        } catch (error: unknown) {
          // GitLab rejects positions for lines outside the diff (HTTP 400).
          this.#logger?.warn('gitlab.publish.inline_fallback', {
            project_id: projectId,
            mr_iid: mrIid,
            file_path: finding.filePath,
            error: error instanceof Error
              ? error.message
              : String(error),
          });

          await this.#writer.createDiscussion(projectId, mrIid, body);
        }
      else
        await this.#writer.createDiscussion(projectId, mrIid, body);

      discussionsCreated += 1;
    }

    let discussionsResolved = 0;
    for (const [fp, discussion] of existingByFingerprint) {
      if (activeFingerprints.has(fp) || discussion.resolved)
        continue;

      await this.#writer.resolveDiscussion(projectId, mrIid, discussion.id, true);
      discussionsResolved += 1;
    }

    const approval = await this.#syncApproval(job, result);

    this.#logger?.info('gitlab.publish', {
      project_id: projectId,
      mr_iid: mrIid,
      summary_updated: summaryUpdated,
      discussions_created: discussionsCreated,
      discussions_resolved: discussionsResolved,
      findings_active: activeFindings.length,
      approval,
    });
  }

  /**
   * Consultative GitLab Approve for the team lead: `ok` → approve this SHA;
   * `risks`/`blockers` → drop the bot's own approval. Presence/unavailable
   * comments must not look like a green review.
   */
  async #syncApproval(
    job: JobKey,
    result: ReviewResult,
  ): Promise<'approved' | 'unapproved' | 'skipped' | 'failed'> {
    if (isPresenceAck(result) || isUnavailableReview(result))
      return 'skipped';

    const { projectId, mrIid, headSha } = job;
    try {
      if (result.verdict === 'ok') {
        await this.#writer.approveMr(projectId, mrIid, headSha);
        return 'approved';
      }

      await this.#writer.unapproveMr(projectId, mrIid);
      return 'unapproved';
    } catch (error) {
      this.#logger?.warn('gitlab.approval_failed', {
        project_id: projectId,
        mr_iid: mrIid,
        sha: headSha,
        verdict: result.verdict,
        err: error instanceof Error
          ? error.message
          : String(error),
      });

      return 'failed';
    }
  }

  async #publishSummary(
    job: JobKey,
    result: ReviewResult,
    activeFindings: readonly Finding[],
    freshSummary: boolean,
    locale: ReviewLocale,
  ): Promise<boolean> {
    const { projectId, mrIid } = job;
    const body = buildSummaryBody(job, result, activeFindings, locale, this.#translator);
    const notes = await this.#writer.listNotes(projectId, mrIid);
    const summaries = notes.filter((note) => note.body.includes(SUMMARY_MARKER));
    const inProgress = lastNoteWithAck(summaries, job.headSha);
    const existing = inProgress ?? (freshSummary
      ? undefined
      : summaries[0]);

    // Retries while waiting on CI must not rotate the joke for this SHA.
    const ackKind = presenceKindOf(result);
    const sameAck =
      isPresenceAck(result)
      && !!ackKind
      && !!existing
      && existing.body.includes(ackMarker(job.headSha, ackKind));

    if (sameAck)
      return false;

    if (existing) {
      await this.#writer.updateNote(projectId, mrIid, existing.id, body);
      return true;
    }

    await this.#writer.createNote(projectId, mrIid, body);
    return false;
  }
}

/** Newest presence ack for this SHA — the note this run should keep editing. */
function lastNoteWithAck(notes: ReadonlyArray<{ id: number; body: string }>, sha: string) {
  const needle = `<!-- mira:ack:${sha}:`;
  for (let i = notes.length - 1; i >= 0; i--) {
    const note = notes[i];

    if (note && note.body.includes(needle))
      return note;
  }
}

function formatLocation(finding: Finding): string {
  if (finding.lineStart !== undefined)
    return `${finding.filePath}:${String(finding.lineStart)}`;

  return finding.filePath;
}

function buildSummaryBody(
  job: JobKey,
  result: ReviewResult,
  activeFindings: readonly Finding[],
  locale: ReviewLocale,
  translator: Translator,
): string {
  const sha = job.headSha.slice(0, 7);

  if (isUnavailableReview(result) || isPresenceAck(result)) {
    const lines = [SUMMARY_MARKER];

    if (isPresenceAck(result)) {
      const kind = presenceKindOf(result);

      if (kind)
        lines.push(ackMarker(job.headSha, kind));
    }

    lines.push(
      '',
      result.summary,
      '',
      translator.text(locale, 'publisher', 'summary.commit', { sha }),
    );
    return lines.join('\n');
  }

  const tally = formatSeverityTally(activeFindings, locale, translator);
  const findingsLine =
    tally.length > 0
      ? translator.text(locale, 'publisher', 'summary.found', { tally })
      : translator.text(locale, 'publisher', 'summary.none');

  const lines: string[] = [
    SUMMARY_MARKER,
    '',
    translator.text(locale, 'publisher', 'summary.heading'),
    '',
    translator.text(locale, 'publisher', 'summary.verdict', {
      label: translator.text(locale, 'publisher', `verdict.${result.verdict}`),
    }),
    '',
    findingsLine,
    '',
    result.summary,
  ];

  if (result.degradations && result.degradations.length > 0) {
    lines.push('', translator.text(locale, 'publisher', 'summary.missed'));
    for (const note of result.degradations) lines.push(`- ${note}`);
  }

  lines.push('', translator.text(locale, 'publisher', 'summary.commit', { sha }));
  return lines.join('\n');
}

function buildFindingBody(
  finding: Finding,
  fingerprint: string,
  locale: ReviewLocale,
  translator: Translator,
): string {
  const severity = translator.text(locale, 'publisher', `severity.${finding.severity}`);
  const category = translator.text(locale, 'publisher', `category.${finding.category}`);
  const lines: string[] = [
    findingMarker(fingerprint),
    '',
    `**${severity}** · ${category} · \`${formatLocation(finding)}\``,
    '',
    finding.message,
  ];

  if (finding.rationale !== undefined)
    lines.push('', `${translator.text(locale, 'publisher', 'summary.why')} ${finding.rationale}`);

  if (finding.suggestion !== undefined)
    lines.push('', `${translator.text(locale, 'publisher', 'summary.how')} ${finding.suggestion}`);

  return lines.join('\n');
}
