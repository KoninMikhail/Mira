/**
 * Applies one worker result to the ledger and, when it wins the transition,
 * publishes it. Publication runs before `finish`, so a GitLab error leaves the
 * row `dispatched` and the redelivered result can try again.
 */
import type { ReplyOutput, WorkerFailure, WorkerResult } from '../../contracts/worker/index.ts';
import { isPresent } from '../../shared/lib/guards/index.ts';
import { DESCRIPTION_UPDATED_REPLY } from '../assistant/index.ts';
import { chatErrorKind, composeChatStatus, replyBody, statusBody } from '../chatops/index.ts';
import { CI_RETRY_MS, isExplicitReview, readiness } from '../ci/index.ts';
import type { CoreLogger } from '../dispatch/index.ts';
import type { ProjectPolicy } from '../policy/index.ts';
import type {
  CiWatchStore,
  Clock,
  CommandLedger,
  CommandRecord,
  CommandStatus,
  Publisher,
  PresenceSnapshot,
  StateStore,
  Translator,
  VcsCiReader,
  VcsReader,
  VcsWriter,
} from '../ports/index.ts';
import {
  isUnavailableReview,
  pickUnavailableReviewSummary,
  unavailableReviewResult,
} from '../unavailable-review.ts';
import { preservesDescriptionContext } from './preserves-description-context.ts';
import { unavailableKindFor } from './unavailable-kind-for.ts';

/** Index is `attempt - 1`: the first retry waits 15 s, the second 60 s. */
export const RETRY_BACKOFF_MS: readonly number[] = [15_000, 60_000];

export const MAX_ATTEMPTS = 3;

const LOST: WorkerFailure = {
  class: 'deadline',
  code: 'timeout',
  message: 'no worker result before the deadline',
};

export interface ResultHandlerDeps {
  onIntent?: (record: CommandRecord, output: ReplyOutput) => Promise<void>;
  ciReader?: VcsCiReader;
  watches?: CiWatchStore;
  ledger: CommandLedger;
  reader: VcsReader;
  publisher: Publisher;
  store: StateStore;
  writer: Pick<
    VcsWriter,
    'updateMrDescription' | 'addDiscussionNote' | 'createNote' | 'updateNote'
  >;
  /** `MIRA_PUBLISHER=gitlab`, same switch as the legacy assistant. */
  publishReplies: boolean;
  translator: Translator;
  resolvePolicy(projectId: string): ProjectPolicy;
  clock: Clock;
  logger: CoreLogger;
}

export type ResultDisposition =
  | 'published'
  | 'duplicate'
  | 'unknown'
  | 'stale-attempt'
  | 'stale-head'
  | 'stale-description'
  | 'retry-scheduled'
  | 'failed-published'
  | 'failed-logged';

export interface ResultHandler {
  handle(result: WorkerResult): Promise<ResultDisposition>;
  /** Sweeper: no result arrived before the deadline plus grace. */
  expire(record: CommandRecord): Promise<ResultDisposition>;
}

type TerminalFailureStatus = 'failed' | 'expired';

function isTerminal(status: CommandStatus): boolean {
  return (
    status === 'succeeded' || status === 'failed' || status === 'stale' || status === 'expired'
  );
}

function isStaleAttempt(record: CommandRecord, attempt: number): boolean {
  if (record.status === 'retry-wait')
    return true;
  return attempt !== record.attempt;
}

function isRetryable(failure: WorkerFailure, attempt: number): boolean {
  if (attempt >= MAX_ATTEMPTS)
    return false;
  return failure.class === 'transient' || failure.class === 'deadline';
}

function explicitReview(record: CommandRecord): boolean {
  return isExplicitReview(record.meta.trigger ?? 'push');
}

function headMoved(refs: { headSha: string } | undefined, headSha: string): boolean {
  if (!isPresent(refs))
    return false;
  return refs.headSha !== headSha;
}

function targetFields(record: CommandRecord): Record<string, unknown> {
  const discussionId = record.meta.discussionId;
  if (!isPresent(discussionId))
    return { project_id: record.projectId, mr_iid: record.mrIid };
  return {
    project_id: record.projectId,
    mr_iid: record.mrIid,
    discussion_id: discussionId,
  };
}

async function publicationSnapshot(
  deps: ResultHandlerDeps,
  record: CommandRecord,
): Promise<PresenceSnapshot | undefined> {
  if (!deps.ciReader)
    return undefined;
  try {
    return await deps.ciReader.getPresenceSnapshot(record.projectId, record.mrIid, record.headSha);
  } catch {
    deps.logger.warn('review.readiness.unavailable', targetFields(record));
    return { description: '', jobs: [], ciUnavailable: true };
  }
}

export function createResultHandler(deps: ResultHandlerDeps): ResultHandler {
  async function postReply(record: CommandRecord, body: string): Promise<void> {
    const discussionId = record.meta.discussionId;
    if (isPresent(discussionId)) {
      await deps.writer.addDiscussionNote(record.projectId, record.mrIid, discussionId, body);
      return;
    }
    await deps.writer.createNote(record.projectId, record.mrIid, body);
  }

  function statusModel(record: CommandRecord, model?: string): string {
    const named = isPresent(model) && model.trim() !== '';
    if (named)
      return model;
    return deps.resolvePolicy(record.projectId).model;
  }

  async function editAck(record: CommandRecord, body: string): Promise<boolean> {
    const ackNoteId = record.meta.ackNoteId;
    if (!isPresent(ackNoteId))
      return false;
    await deps.writer.updateNote(record.projectId, record.mrIid, ackNoteId, body);
    return true;
  }

  async function publishAckError(
    record: CommandRecord,
    failure: WorkerFailure,
    model?: string,
  ): Promise<void> {
    const policy = deps.resolvePolicy(record.projectId);
    const text = composeChatStatus(
      deps.translator,
      {
        kind: 'error',
        error: chatErrorKind(failure.code),
        model: statusModel(record, model),
      },
      policy.locale,
    );
    const body = statusBody(text);
    if (await editAck(record, body))
      return;
    await postReply(record, body);
  }

  async function publishUnavailable(record: CommandRecord, failure: WorkerFailure): Promise<void> {
    const kind = unavailableKindFor(failure.code);
    const policy = deps.resolvePolicy(record.projectId);
    const summary = pickUnavailableReviewSummary(
      deps.translator,
      kind,
      Math.random,
      failure.message,
      policy.locale,
    );
    const result = unavailableReviewResult(summary);
    await deps.publisher.publish({
      job: { projectId: record.projectId, mrIid: record.mrIid, headSha: record.headSha },
      result,
      freshSummary: explicitReview(record),
    });
    const reviewKey = record.meta.reviewKey;
    if (isPresent(reviewKey))
      await deps.store.record(reviewKey, result);
  }

  async function publishReview(
    record: CommandRecord,
    result: Extract<WorkerResult, { kind: 'review' }>,
  ): Promise<ResultDisposition> {
    if (result.outcome.status === 'failed')
      return settleFailure(record, result.outcome.failure, 'failed');
    const refs = await deps.reader.getDiffRefs(record.projectId, record.mrIid);
    const moved = headMoved(refs, result.headSha);
    const snapshot = moved
      ? undefined
      : await publicationSnapshot(deps, record);
    const closed = snapshot?.state && snapshot.state !== 'opened';
    const stale = moved || (snapshot?.headSha && snapshot.headSha !== result.headSha);
    // A finished automatic review is dropped after close/merge. An explicit
    // `@mira review` still publishes: the user asked for this SHA.
    if (stale || (closed && !explicitReview(record))) {
      await deps.ledger.finish(
        record.commandId,
        record.attempt,
        'stale',
        undefined,
        deps.clock.now(),
      );
      return 'stale-head';
    }
    const reviewKey = record.meta.reviewKey;
    if (isPresent(reviewKey))
      deps.logger.info('review.harness', {
        command_id: record.commandId,
        model: result.model,
        harness_revision: result.harnessRevision,
      });
    const job = { projectId: record.projectId, mrIid: record.mrIid, headSha: result.headSha };
    const timedOut = reviewKey?.promptVersion.endsWith('+ci.timeout') === true;
    const status = snapshot && readiness(snapshot, timedOut);
    await deps.publisher.publish({
      job,
      ...(status && { readiness: status }),
      result: result.outcome.output,
      publication: { id: record.commandId, automatic: !explicitReview(record) },
      freshSummary: explicitReview(record),
    });
    if (isPresent(record.meta.ackNoteId) && deps.publishReplies) {
      const policy = deps.resolvePolicy(record.projectId);
      await editAck(
        record,
        statusBody(
          composeChatStatus(deps.translator, { kind: 'done', task: 'review' }, policy.locale),
        ),
      );
    }
    if (isPresent(reviewKey))
      await deps.store.record(reviewKey, result.outcome.output);
    const tracking = !snapshot?.state || snapshot.state === 'opened';
    if (deps.watches && status && tracking && !isUnavailableReview(result.outcome.output)) {
      await deps.watches.cancelWait(job);
      await deps.watches.schedule(
        {
          kind: 'review',
          job: {
            ...job,
            verdict: result.outcome.output.verdict,
            reviewedAt: record.createdAt,
            timedOut,
            last: status,
          },
        },
        CI_RETRY_MS,
      );
    }
    await deps.ledger.finish(
      record.commandId,
      record.attempt,
      'succeeded',
      undefined,
      deps.clock.now(),
    );
    return 'published';
  }

  async function publishDescription(
    record: CommandRecord,
    description: string,
  ): Promise<ResultDisposition> {
    const policy = deps.resolvePolicy(record.projectId);
    const original = record.command.mr.description;
    if (deps.publishReplies) {
      const preservesContext = preservesDescriptionContext(original, description);
      const current = await deps.reader.getMrDescription(record.projectId, record.mrIid);
      // A redelivery after a successful PUT may only need to finish the status note.
      const changed = current !== original && current !== description;
      if (changed || !preservesContext) {
        const reason = changed
          ? 'rewriteChanged'
          : 'rewriteIncomplete';
        const warning = deps.translator.text(policy.locale, 'chatops', reason);
        const notice = replyBody(warning);
        if (!(await editAck(record, notice)))
          await postReply(record, notice);
        await deps.ledger.finish(
          record.commandId,
          record.attempt,
          changed
            ? 'stale'
            : 'failed',
          undefined,
          deps.clock.now(),
        );
        return changed
          ? 'stale-description'
          : 'failed-published';
      }
      if (current !== description)
        await deps.writer.updateMrDescription(record.projectId, record.mrIid, description);
    }
    const done = isPresent(record.meta.ackNoteId)
      ? composeChatStatus(deps.translator, { kind: 'done', task: 'rewrite' }, policy.locale)
      : DESCRIPTION_UPDATED_REPLY;
    const body = replyBody(done);
    if (deps.publishReplies) {
      if (!(await editAck(record, body)))
        await postReply(record, body);
      deps.logger.info('assistant.rewrite_description', targetFields(record));
    } else
      deps.logger.info('assistant.rewrite_description.dry_run', {
        ...targetFields(record),
        description,
        body,
      });
    await deps.ledger.finish(
      record.commandId,
      record.attempt,
      'succeeded',
      undefined,
      deps.clock.now(),
    );
    return 'published';
  }

  async function publishReply(record: CommandRecord, text: string): Promise<ResultDisposition> {
    const body = replyBody(text);
    if (deps.publishReplies) {
      if (!(await editAck(record, body)))
        await postReply(record, body);
      deps.logger.info('assistant.reply', targetFields(record));
    } else
      deps.logger.info('assistant.reply.dry_run', { ...targetFields(record), body });
    await deps.ledger.finish(
      record.commandId,
      record.attempt,
      'succeeded',
      undefined,
      deps.clock.now(),
    );
    return 'published';
  }

  async function settleFailure(
    record: CommandRecord,
    failure: WorkerFailure,
    terminalStatus: TerminalFailureStatus,
  ): Promise<ResultDisposition> {
    const now = deps.clock.now();
    if (isRetryable(failure, record.attempt)) {
      const delay = RETRY_BACKOFF_MS[record.attempt - 1];
      if (isPresent(delay)) {
        const dueAt = new Date(now.getTime() + delay);
        await deps.ledger.scheduleRetry(record.commandId, record.attempt, dueAt, failure, now);
        return 'retry-scheduled';
      }
    }
    if (failure.class === 'stale-input') {
      await deps.ledger.finish(record.commandId, record.attempt, 'stale', failure, now);
      return 'stale-head';
    }
    if (record.kind === 'review') {
      await publishUnavailable(record, failure);
      if (deps.publishReplies && isPresent(record.meta.ackNoteId))
        await publishAckError(record, failure);
      await deps.ledger.finish(record.commandId, record.attempt, terminalStatus, failure, now);
      return 'failed-published';
    }
    deps.logger.error('assistant.failed', {
      command_id: record.commandId,
      kind: record.kind,
      code: failure.code,
      message: failure.message,
    });
    if (deps.publishReplies) {
      await publishAckError(record, failure);
      await deps.ledger.finish(record.commandId, record.attempt, terminalStatus, failure, now);
      return 'failed-published';
    }
    await deps.ledger.finish(record.commandId, record.attempt, terminalStatus, failure, now);
    return 'failed-logged';
  }

  async function settle(
    record: CommandRecord,
    outcome: WorkerResult['outcome'],
    result: WorkerResult | undefined,
    terminalStatus: TerminalFailureStatus,
  ): Promise<ResultDisposition> {
    if (outcome.status === 'failed')
      return settleFailure(record, outcome.failure, terminalStatus);
    if (!isPresent(result))
      throw new Error('succeeded worker result is missing');
    if (result.kind === 'review')
      return publishReview(record, result);
    if (result.kind === 'describe') {
      if (result.outcome.status === 'failed')
        throw new Error('succeeded worker result is missing');
      return publishDescription(record, result.outcome.output.description);
    }
    if (result.outcome.status === 'failed')
      throw new Error('succeeded worker result is missing');
    const output = result.outcome.output;
    const requested = record.command.kind === 'reply' && record.command.payload.routing;
    const routed = requested && output.decision && deps.publishReplies && deps.onIntent;
    if (routed) {
      if (result.headSha !== record.headSha) {
        await deps.ledger.finish(
          record.commandId,
          record.attempt,
          'stale',
          undefined,
          deps.clock.now(),
        );
        return 'stale-head';
      }
      await routed(record, output);
      await deps.ledger.finish(
        record.commandId,
        record.attempt,
        'succeeded',
        undefined,
        deps.clock.now(),
      );
      return 'published';
    }
    return publishReply(record, output.body);
  }

  return {
    async handle(result) {
      const record = await deps.ledger.get(result.commandId);
      if (!isPresent(record)) {
        deps.logger.warn('result.unknown', { command_id: result.commandId });
        return 'unknown';
      }
      if (isTerminal(record.status))
        return 'duplicate';
      if (record.command.kind !== result.kind)
        return 'unknown';
      if (isStaleAttempt(record, result.attempt)) {
        deps.logger.info('result.stale_attempt', {
          command_id: result.commandId,
          attempt: result.attempt,
          record_attempt: record.attempt,
        });
        return 'stale-attempt';
      }
      return settle(record, result.outcome, result, 'failed');
    },

    expire(record) {
      return settle(record, { status: 'failed', failure: LOST }, undefined, 'expired');
    },
  };
}
