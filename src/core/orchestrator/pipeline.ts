/**
 * The review pipeline: prepares one {@link ReviewJob} and hands it to the worker.
 *
 * (optional CI classify) → seen? (skip unless chatops/manual) → presence ack →
 * CI evidence → dispatch.
 *
 * It depends only on domain types + ports + pure-core helpers (no adapters), so
 * it is unit-testable with fakes. Logger/metrics are passed as minimal
 * structural interfaces to keep `core` free of the observability adapter.
 */
import type { CiContext } from '../../contracts/worker/index.ts';
import { isPresent } from '../../shared/lib/guards/index.ts';
import { composeChatStatus, statusBody, type ChatErrorKind } from '../chatops/index.ts';
import {
  CI_GRACE_MS,
  CI_WAIT_TIMEOUT_MS,
  ciContextForKind,
  ciOutcomeMayChange,
  foldCiIntoPromptVersion,
  isExplicitReview,
  loadCiFailures,
  readiness,
  resolvePresenceKind,
  skipsCiWait,
  type PresenceKind,
  type Readiness,
} from '../ci/index.ts';
import type { ReviewDispatch } from '../dispatch/index.ts';
import type { ReviewJob } from '../domain/index.ts';
import type { ProjectPolicy } from '../policy/index.ts';
import type {
  CiJob,
  Clock,
  Publisher,
  ReviewKey,
  StateStore,
  Translator,
  VcsCiReader,
  VcsWriter,
} from '../ports/index.ts';
import {
  composePresenceSummary,
  presenceAckResult,
  type PresenceAckKind,
} from '../presence/index.ts';

/** Max wait for GitLab diff refs, from `job.enqueuedAt`. */
export const DIFF_REFS_WAIT_MS = 30 * 60_000;

/** Structural logger (the observability `Logger` satisfies this). */
export interface PipelineLogger {
  info(msg: string, fields?: Record<string, unknown>): void;
  warn(msg: string, fields?: Record<string, unknown>): void;
  error(msg: string, fields?: Record<string, unknown>): void;
}

/** Optional metric hooks; wired to the registry at the composition root. */
export interface PipelineHooks {
  onReviewStart?(): void;
}

export interface ReviewPipelineDeps {
  resolvePolicy: (projectId: string) => ProjectPolicy;
  /** Hands the review to the worker. */
  dispatch: ReviewDispatch;
  publisher: Publisher;
  store: StateStore;
  logger: PipelineLogger;
  clock: Clock;
  /** Fixed bot copy. Presence comments go through this port. */
  translator: Translator;
  /** Behavior versions pinned into the idempotency key. */
  promptVersion: string;
  partitionVersion: string;
  hooks?: PipelineHooks;
  /** When set, auto-triggers wait on conflicts and required CI before dispatch. */
  ciReader?: VcsCiReader;
  onExplicitReady?: () => Promise<void>;
  /** Max wait for GitLab diff refs, from job.enqueuedAt. Default {@link DIFF_REFS_WAIT_MS}. */
  diffRefsWaitMs?: number;
  /** Persist deferred conflicts, CI or diff refs without marking {@link StateStore.seen}. */
  onWaiting?: (job: ReviewJob) => void | Promise<void>;
  /**
   * Called when this SHA's CI may still change without a new commit (red or
   * timeout). Lets the composition root react when CI may still change for the same SHA.
   */
  onCiMayChange?: (job: ReviewJob) => void;
  /** Override presence copy (tests). */
  pickPresenceSummary?: (kind: PresenceAckKind, description: string) => string;
  ciGraceMs?: number;
  ciWaitTimeoutMs?: number;
  /** Edits the ChatOps `@mira review` status note when dispatch cannot start. */
  writer?: Pick<VcsWriter, 'updateNote'>;
  publishReplies?: boolean;
}

/**
 * Create the job handler. The returned function is what the worker loop runs
 * per job. A missing diff-ref set re-enqueues until the wait expires; a dead
 * command bus leaves the ledger row for the sweeper. Dispatcher errors propagate.
 */
export function createReviewPipeline(deps: ReviewPipelineDeps): (job: ReviewJob) => Promise<void> {
  return async function handle(input: ReviewJob): Promise<void> {
    const job = { ...input };
    const policy = deps.resolvePolicy(job.projectId);

    const logFields = {
      project_id: job.projectId,
      mr_iid: job.mrIid,
      head_sha: job.headSha,
    };

    let presence = await classifyPresence(deps, job, logFields);
    if (job.trigger === 'chatops' && presence.newHead) {
      // The command targets the MR. A moved-head snapshot has no CI evidence.
      job.headSha = presence.newHead;
      logFields.head_sha = job.headSha;
      presence = await classifyPresence(deps, job, logFields);
      if (presence.newHead)
        return waitForDispatch(deps, { ...job, headSha: presence.newHead }, policy, logFields);
    }
    if (presence.stale) {
      // A fixup before the first review must not strand the WAIT comment.
      const follow = (job.conflictSha || !policy.reviewOn.push) && !isExplicitReview(job.trigger);
      if (follow && presence.newHead)
        await deps.onWaiting?.({
          ...job,
          headSha: presence.newHead,
          enqueuedAt: deps.clock.now().toISOString(),
        });
      deps.logger.info('review.skip.stale', logFields);
      return;
    }

    if (isExplicitReview(job.trigger))
      await deps.onExplicitReady?.();
    else if (await deferConflict(deps, job, presence, logFields))
      return;

    if (job.conflictSha) {
      const origin = { ...job, headSha: job.conflictSha };
      try {
        await deps.publisher.clearConflict?.(origin);
      } catch {
        deps.logger.warn('review.conflict.cleanup_failed', logFields);
      }
      delete job.conflictSha;
      if (!isExplicitReview(job.trigger))
        job.enqueuedAt = deps.clock.now().toISOString();
      presence.afterConflict = true;
    }

    if (presence.kind === 'wait') {
      await deps.onWaiting?.(job);
      await publishPresenceAck(deps, job, presence.kind, presence, logFields);

      deps.logger.info('review.ci.wait', logFields);

      return;
    }

    const reviewKey: ReviewKey = {
      projectId: job.projectId,
      mrIid: job.mrIid,
      headSha: job.headSha,
      promptVersion: foldCiIntoPromptVersion(deps.promptVersion, presence.kind),
      partitionVersion: deps.partitionVersion,
    };

    if (await deps.store.seen(reviewKey)) {
      if (!isExplicitReview(job.trigger)) {
        if (ciOutcomeMayChange(presence.kind))
          deps.onCiMayChange?.(job);

        deps.logger.info('review.skip.seen', {
          ...logFields,
          prompt_version: reviewKey.promptVersion,
        });

        return;
      }

      deps.logger.info('review.rereview', {
        ...logFields,
        prompt_version: reviewKey.promptVersion,
        trigger: job.trigger,
      });

      await publishPresenceAck(deps, job, 'rereview', presence, logFields);
    } else if (presence.kind)
      await publishPresenceAck(deps, job, presence.kind, presence, logFields);
    else if (presence.afterConflict)
      await publishPresenceAck(deps, job, 'rereview', presence, logFields);

    const ci = await loadCiEvidence(deps, job, presence);
    const outcome = await deps.dispatch({ job, policy, reviewKey, ci });
    if (outcome === 'not-ready' || (outcome === 'stale-head' && job.trigger === 'chatops'))
      return waitForDispatch(deps, job, policy, logFields);
    if (outcome === 'bus-unavailable') {
      deps.logger.warn('review.dispatch_bus_failed', logFields);
      await failChatStatus(deps, job, policy, 'network');
      return;
    }
    if (outcome === 'dispatched')
      deps.hooks?.onReviewStart?.();
    if (ciOutcomeMayChange(presence.kind))
      deps.onCiMayChange?.(job);
    deps.logger.info('review.dispatched', {
      ...logFields,
      prompt_version: reviewKey.promptVersion,
      outcome,
    });
  };
}

async function waitForDispatch(
  deps: ReviewPipelineDeps,
  job: ReviewJob,
  policy: ProjectPolicy,
  logFields: LogFields,
): Promise<void> {
  const parsed = Date.parse(job.enqueuedAt);
  const ageMs = Number.isFinite(parsed)
    ? deps.clock.now().getTime() - parsed
    : 0;
  const limitMs = deps.diffRefsWaitMs ?? DIFF_REFS_WAIT_MS;
  if (ageMs < limitMs) {
    deps.logger.info('review.dispatch.waiting', logFields);
    await deps.onWaiting?.(job);
    return;
  }
  deps.logger.warn('review.dispatch.gave_up', { ...logFields, waited_ms: ageMs });
  await failChatStatus(deps, job, policy, 'timeout');
}

async function failChatStatus(
  deps: ReviewPipelineDeps,
  job: ReviewJob,
  policy: ProjectPolicy,
  error: ChatErrorKind,
): Promise<void> {
  if (deps.publishReplies !== true)
    return;

  const writer = deps.writer;
  const ackNoteId = job.ackNoteId;
  if (!isPresent(writer))
    return;
  if (!isPresent(ackNoteId))
    return;

  const text = composeChatStatus(
    deps.translator,
    { kind: 'error', error, model: policy.model },
    policy.locale,
  );
  await writer.updateNote(job.projectId, job.mrIid, ackNoteId, statusBody(text));
}

type LogFields = { project_id: string; mr_iid: number; head_sha: string };

interface PresenceClassify {
  kind: PresenceKind | undefined;
  afterConflict?: boolean;
  draft?: boolean;
  evidence?: PresenceKind;
  status?: Readiness;
  stale?: boolean;
  newHead?: string;
  description: string;
  jobs: readonly CiJob[];
}

async function deferConflict(
  deps: ReviewPipelineDeps,
  job: ReviewJob,
  presence: PresenceClassify,
  fields: LogFields,
): Promise<boolean> {
  const merge = presence.status?.merge;
  // A failed read or asynchronous GitLab check is not proof of resolution.
  const uncertain = !merge || merge === 'checking' || presence.draft;
  const recheck = job.conflictSha && uncertain;
  if (merge !== 'conflict' && !recheck)
    return false;
  const conflictSha = job.conflictSha ?? job.headSha;
  await deps.onWaiting?.({ ...job, conflictSha });
  if (merge === 'conflict')
    await deps.publisher.waitForConflict?.({ ...job, headSha: conflictSha });
  deps.logger.info('review.conflict.wait', fields);
  return true;
}

async function classifyPresence(
  deps: ReviewPipelineDeps,
  job: ReviewJob,
  logFields: LogFields,
): Promise<PresenceClassify> {
  if (!deps.ciReader)
    return { kind: undefined, description: '', jobs: [] };

  try {
    const snapshot = await deps.ciReader.getPresenceSnapshot(job.projectId, job.mrIid, job.headSha);
    const closed = snapshot.state && snapshot.state !== 'opened';
    // Automatic review stops on a closed MR. `@mira review` / CLI still run.
    if (closed && !isExplicitReview(job.trigger))
      return { kind: undefined, description: '', jobs: [], stale: true };
    if (job.conflictSha && (!snapshot.state || !snapshot.headSha))
      return { kind: undefined, description: '', jobs: [] };
    if (snapshot.headSha && snapshot.headSha !== job.headSha)
      return {
        kind: undefined,
        description: '',
        jobs: [],
        stale: true,
        ...((!snapshot.draft || job.conflictSha || job.trigger === 'chatops') && {
          newHead: snapshot.headSha,
        }),
      };
    if (snapshot.ciUnavailable)
      return {
        kind: undefined,
        description: snapshot.description,
        jobs: [],
        status: readiness(snapshot),
        draft: snapshot.draft === true,
      };
    const nowMs = deps.clock.now().getTime();
    const parsed = Date.parse(job.enqueuedAt);
    const enqueuedAtMs = Number.isFinite(parsed) && !job.conflictSha
      ? parsed
      : nowMs;
    const kind = resolvePresenceKind({
      jobs: snapshot.jobs,
      pipelineStatus: snapshot.pipelineStatus,
      nowMs,
      enqueuedAtMs,
      graceMs: deps.ciGraceMs ?? CI_GRACE_MS,
      timeoutMs: deps.ciWaitTimeoutMs ?? CI_WAIT_TIMEOUT_MS,
    });
    const status = readiness(snapshot, kind === 'timeout');
    return {
      kind: skipsCiWait(job.trigger)
        ? undefined
        : kind,
      evidence: kind,
      draft: snapshot.draft === true,
      status,
      description: snapshot.description,
      jobs: snapshot.jobs,
    };
  } catch (err: unknown) {
    deps.logger.warn('review.ci.error', { ...logFields, error: messageOf(err) });

    return { kind: undefined, description: '', jobs: [] };
  }
}

async function publishPresenceAck(
  deps: ReviewPipelineDeps,
  job: ReviewJob,
  kind: PresenceAckKind,
  presence: PresenceClassify,
  logFields: LogFields,
): Promise<void> {
  const { description, status } = presence;
  const locale = deps.resolvePolicy(job.projectId).locale;
  let summary: string;
  const specialStart = presence.afterConflict && !presence.kind;
  if (specialStart || status?.ci === 'blocked' || status?.ci === 'canceled')
    summary = deps.translator.text(locale, 'publisher', 'readiness.start');
  else if (deps.pickPresenceSummary)
    summary = deps.pickPresenceSummary(kind, description);
  else
    summary = composePresenceSummary(deps.translator, kind, Math.random, locale);
  await deps.publisher.publish({
    job,
    result: presenceAckResult(summary, kind),
    ...(presence.afterConflict && { afterConflict: true }),
    readiness: status,
    freshSummary: isExplicitReview(job.trigger),
  });

  deps.logger.info('review.presence', { ...logFields, kind });
}

async function loadCiEvidence(
  deps: ReviewPipelineDeps,
  job: ReviewJob,
  presence: PresenceClassify,
): Promise<CiContext | undefined> {
  const kind = presence.evidence ?? presence.kind;
  const unavailable = presence.status?.ci === 'blocked' || presence.status?.ci === 'canceled';
  if (!isPresent(kind) || unavailable)
    return undefined;

  const failures =
    kind === 'red' && deps.ciReader
      ? await loadCiFailures(deps.ciReader, job.projectId, presence.jobs)
      : [];
  return ciContextForKind(kind, failures);
}

function messageOf(err: unknown): string {
  return err instanceof Error
    ? err.message
    : String(err);
}
