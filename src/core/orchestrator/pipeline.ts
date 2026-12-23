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
  resolvePresenceKind,
  skipsCiWait,
  type PresenceKind,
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
  /** When set, auto-triggers wait on required CI before dispatch. */
  ciReader?: VcsCiReader;
  /** Max wait for GitLab diff refs, from job.enqueuedAt. Default {@link DIFF_REFS_WAIT_MS}. */
  diffRefsWaitMs?: number;
  /**
   * Called when the job yields because required CI is still running. The
   * composition root re-enqueues after a delay. Must not mark {@link StateStore.seen}.
   */
  onWaiting?: (job: ReviewJob) => void;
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
  return async function handle(job: ReviewJob): Promise<void> {
    const policy = deps.resolvePolicy(job.projectId);

    const logFields = {
      project_id: job.projectId,
      mr_iid: job.mrIid,
      head_sha: job.headSha,
    };

    const presence = await classifyPresence(deps, job, logFields);

    if (presence.kind === 'wait') {
      await publishPresenceAck(deps, job, presence.kind, presence.description, logFields);
      deps.onWaiting?.(job);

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

      await publishPresenceAck(deps, job, 'rereview', presence.description, logFields);
    } else if (presence.kind)
      await publishPresenceAck(deps, job, presence.kind, presence.description, logFields);

    const ci = await loadCiEvidence(deps, job, presence);
    const outcome = await deps.dispatch({ job, policy, reviewKey, ci });
    if (outcome === 'not-ready') {
      const parsed = Date.parse(job.enqueuedAt);
      const ageMs = Number.isFinite(parsed)
        ? deps.clock.now().getTime() - parsed
        : 0;
      const limitMs = deps.diffRefsWaitMs ?? DIFF_REFS_WAIT_MS;
      if (ageMs < limitMs) {
        deps.logger.info('review.dispatch.waiting', logFields);
        deps.onWaiting?.(job);
        return;
      }
      deps.logger.warn('review.dispatch.gave_up', { ...logFields, waited_ms: ageMs });
      await failChatStatus(deps, job, policy, 'timeout');
      return;
    }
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
  description: string;
  jobs: readonly CiJob[];
}

async function classifyPresence(
  deps: ReviewPipelineDeps,
  job: ReviewJob,
  logFields: LogFields,
): Promise<PresenceClassify> {
  if (!deps.ciReader || skipsCiWait(job.trigger))
    return { kind: undefined, description: '', jobs: [] };

  try {
    const snapshot = await deps.ciReader.getPresenceSnapshot(job.projectId, job.mrIid, job.headSha);
    const nowMs = deps.clock.now().getTime();
    const parsed = Date.parse(job.enqueuedAt);
    const enqueuedAtMs = Number.isFinite(parsed)
      ? parsed
      : nowMs;
    return {
      kind: resolvePresenceKind({
        jobs: snapshot.jobs,
        nowMs,
        enqueuedAtMs,
        graceMs: deps.ciGraceMs ?? CI_GRACE_MS,
        timeoutMs: deps.ciWaitTimeoutMs ?? CI_WAIT_TIMEOUT_MS,
      }),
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
  description: string,
  logFields: LogFields,
): Promise<void> {
  const locale = deps.resolvePolicy(job.projectId).locale;
  const summary = deps.pickPresenceSummary
    ? deps.pickPresenceSummary(kind, description)
    : composePresenceSummary(deps.translator, kind, Math.random, locale);
  await deps.publisher.publish({
    job,
    result: presenceAckResult(summary, kind),
    freshSummary: isExplicitReview(job.trigger),
  });

  deps.logger.info('review.presence', { ...logFields, kind });
}

async function loadCiEvidence(
  deps: ReviewPipelineDeps,
  job: ReviewJob,
  presence: PresenceClassify,
): Promise<CiContext | undefined> {
  if (!isPresent(presence.kind))
    return undefined;

  const failures =
    presence.kind === 'red' && deps.ciReader
      ? await loadCiFailures(deps.ciReader, job.projectId, presence.jobs)
      : [];
  return ciContextForKind(presence.kind, failures);
}

function messageOf(err: unknown): string {
  return err instanceof Error
    ? err.message
    : String(err);
}
