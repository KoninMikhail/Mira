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
import type { Readiness } from '../../../core/ci/index.ts';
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
  ReviewedHead,
  Translator,
  VcsWriter,
} from '../../../core/ports/index.ts';
import { ackMarker, isPresenceAck, presenceKindOf } from '../../../core/presence/index.ts';
import { isUnavailableReview } from '../../../core/unavailable-review.ts';
import { I18nTranslator } from '../../i18n/index.ts';
import { fingerprintFromDiscussion } from './fingerprint-from-discussion.ts';
import { formatReadiness } from './format-readiness.ts';
import { formatSeverityTally } from './format-severity-tally.ts';

export interface GitLabPublisherLogger {
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}

export interface GitLabPublisherOptions {
  writer: VcsWriter;
  onPublished?: (
    job: JobKey,
    publication: NonNullable<PublishInput['publication']>,
    fingerprints: string[],
  ) => Promise<void>;
  botUsername?: string;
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
  readonly #botUsername: string | undefined;
  readonly #ignoreStore: IgnoreStore | undefined;
  readonly #logger: GitLabPublisherLogger | undefined;
  readonly #resolvePosition: GitLabPublisherOptions['resolvePosition'];
  readonly #localeFor: GitLabPublisherOptions['localeFor'];
  readonly #translator: Translator;
  readonly #onPublished: GitLabPublisherOptions['onPublished'];

  constructor(options: GitLabPublisherOptions) {
    this.#writer = options.writer;
    this.#onPublished = options.onPublished;
    this.#botUsername = options.botUsername;
    this.#ignoreStore = options.ignoreStore;
    this.#logger = options.logger;
    this.#resolvePosition = options.resolvePosition;
    this.#localeFor = options.localeFor;
    this.#translator = options.translator ?? new I18nTranslator();
  }

  async #notes(job: JobKey) {
    const notes = await this.#writer.listNotes(job.projectId, job.mrIid);
    return notes
      .filter((note) => !note.system && (!this.#botUsername || note.author === this.#botUsername))
      .sort((a, b) => a.id - b.id);
  }

  async waitForConflict(job: JobKey): Promise<void> {
    const marker = conflictMarker(job);
    const notes = await this.#notes(job);
    if (notes.some((note) => note.body.startsWith(marker)))
      return;
    const locale = this.#localeFor?.(job.projectId) ?? 'ru';
    const message = this.#translator.text(locale, 'publisher', 'readiness.waitConflict');
    await this.#writer.createNote(job.projectId, job.mrIid, `${marker}\n\n${message}`);
  }

  async clearConflict(job: JobKey): Promise<void> {
    if (!this.#botUsername)
      return;
    const marker = conflictMarker(job);
    const wait = `${SUMMARY_MARKER}\n${ackMarker(job.headSha, 'wait')}\n`;
    const discussions = await this.#writer.listDiscussions(job.projectId, job.mrIid);
    for (const discussion of discussions) {
      if (!discussion.individualNote || discussion.notes.length !== 1)
        continue;
      const note = discussion.notes[0];
      if (!note || note.system)
        continue;
      if (note.author !== this.#botUsername)
        continue;
      const temporary = note.body.startsWith(`${marker}\n`) || note.body.startsWith(wait);
      if (!temporary)
        continue;
      try {
        await this.#writer.deleteNote(job.projectId, job.mrIid, note.id);
      } catch {
        this.#logger?.warn('gitlab.conflict_note.delete_failed', {
          project_id: job.projectId,
          mr_iid: job.mrIid,
          note_id: note.id,
        });
      }
    }
  }

  async #replaceStatus(
    job: ReviewedHead,
    text: string,
  ): Promise<'current' | 'pending' | 'superseded'> {
    const notes = await this.#notes(job);
    const marker = readinessMarker(job);
    const summary = notes.findLast((note) => note.body.includes(SUMMARY_MARKER));
    if (summary?.body.includes('<!-- mira:ack:'))
      return 'pending';
    if (!summary || !summary.body.includes(marker))
      return 'superseded';
    const body = withStatus(summary.body, job, text);
    if (body !== summary.body)
      await this.#writer.updateNote(job.projectId, job.mrIid, summary.id, body);
    return 'current';
  }

  async refresh(job: ReviewedHead, status: Readiness): Promise<void> {
    const locale = this.#localeFor?.(job.projectId) ?? 'ru';
    const state = await this.#replaceStatus(job, formatReadiness(status, locale, this.#translator));
    if (state !== 'current')
      return;
    if (job.verdict !== 'ok' || job.last?.canApprove === status.canApprove)
      return;
    if (status.canApprove)
      await this.#writer.approveMr(job.projectId, job.mrIid, job.headSha);
    else
      await this.#writer.unapproveMr(job.projectId, job.mrIid);
  }

  async outdated(job: ReviewedHead, remind: boolean): Promise<void> {
    const locale = this.#localeFor?.(job.projectId) ?? 'ru';
    const state = await this.#replaceStatus(
      job,
      this.#translator.text(locale, 'publisher', 'readiness.outdated'),
    );
    // A delayed wake must not revoke an approval on a newer completed review.
    if (state === 'superseded')
      return;
    if (remind && state === 'current') {
      const marker = `<!-- mira:outdated:${job.headSha}:${job.reviewedAt} -->`;
      const notes = await this.#notes(job);
      if (!notes.some((note) => note.body.includes(marker))) {
        const message = this.#translator.text(locale, 'publisher', 'readiness.remind');
        await this.#writer.createNote(job.projectId, job.mrIid, `${marker}\n\n${message}`);
      }
    }
    if (job.verdict === 'ok' && job.last?.canApprove)
      await this.#writer.unapproveMr(job.projectId, job.mrIid);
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

    const summaryUpdated = await this.#publishSummary(input, activeFindings, locale);

    const isProgress = isPresenceAck(result) || isUnavailableReview(result);
    if (isProgress)
      return;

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

    const approval = await this.#syncApproval(job, result, input.readiness);

    if (input.publication)
      await this.#onPublished?.(job, input.publication, [...activeFingerprints]);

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
    status?: Readiness,
  ): Promise<'approved' | 'unapproved' | 'skipped' | 'failed'> {
    const { projectId, mrIid, headSha } = job;
    try {
      const approve = result.verdict === 'ok' && (!status || status.canApprove);
      if (approve) {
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
    input: PublishInput,
    activeFindings: readonly Finding[],
    locale: ReviewLocale,
  ): Promise<boolean> {
    const { job, result, freshSummary, readiness: status } = input;
    const { projectId, mrIid } = job;
    let body = buildSummaryBody(job, result, activeFindings, locale, this.#translator, status);
    const notes = await this.#notes(job);
    const summaries = notes.filter((note) => note.body.includes(SUMMARY_MARKER));
    const inProgress = lastNoteWithAck(summaries, job.headSha);
    const previous = inProgress ?? (freshSummary
      ? undefined
      : summaries.at(-1));
    const existing = input.afterConflict
      ? undefined
      : previous;

    // Retries while waiting on CI must not rotate the joke for this SHA.
    const ackKind = presenceKindOf(result);
    const sameAck =
      isPresenceAck(result)
      && !!ackKind
      && !!existing
      && existing.body.includes(ackMarker(job.headSha, ackKind));

    if (sameAck && existing)
      body = existing.body;
    if (status)
      body = withStatus(body, job, formatReadiness(status, locale, this.#translator));
    if (existing?.body === body)
      return false;

    if (existing) {
      await this.#writer.updateNote(projectId, mrIid, existing.id, body);
      return true;
    }

    await this.#writer.createNote(projectId, mrIid, body);
    return false;
  }
}

function conflictMarker(job: JobKey): string {
  return `<!-- mira:conflict-wait:${job.headSha} -->`;
}

function readinessMarker(job: JobKey): string {
  return `<!-- mira:readiness:${job.headSha} -->`;
}

function withStatus(body: string, job: JobKey, text: string): string {
  const marker = readinessMarker(job);
  const index = body.lastIndexOf(marker);
  const base = index < 0
    ? body
    : body.slice(0, index).trimEnd();
  return `${base}\n\n${marker}\n${text}`;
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
  status?: Readiness,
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
      label: translator.text(
        locale,
        'publisher',
        status && result.verdict === 'ok'
          ? 'readiness.ok'
          : `verdict.${result.verdict}`,
      ),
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

  lines.push('', translator.text(locale, 'publisher', 'conversation.summary'));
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

  lines.push('', translator.text(locale, 'publisher', `conversation.${finding.severity}`));
  return lines.join('\n');
}
