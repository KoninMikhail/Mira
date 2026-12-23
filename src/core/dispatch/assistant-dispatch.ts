/**
 * Sends a describe or reply command for one assistant note.
 * A missing diff-ref set is skipped. Bus and dispatcher failures stay
 * dispatched so the note is not answered twice.
 */
import type { IntentRouting, ThreadMessage } from '../../contracts/worker/index.ts';
import { isPresent } from '../../shared/lib/guards/index.ts';
import type { IncomingMrNote } from '../assistant/index.ts';
import type { ProjectPolicy } from '../policy/index.ts';
import type { Clock } from '../ports/index.ts';
import type { CommandDispatcher, DispatchOutcome, DispatchRequest } from './dispatcher.ts';
import { noteCommandId } from './note-command-id.ts';
import type { CoreLogger } from './types.ts';

export type AssistantChannel = 'rewrite-description' | 'thread' | 'root';

export type AssistantDispatch = (input: {
  routing?: IntentRouting;
  note: IncomingMrNote;
  channel: AssistantChannel;
  thread: ThreadMessage[];
  discussionId: string | undefined;
  policy: ProjectPolicy;
  ackNoteId?: number;
}) => Promise<'dispatched' | 'skipped'>;

type AssistantInput = Parameters<AssistantDispatch>[0];

/** Non-Error values stay the fixed string. Shared `errorMessage` stringifies them. */
function unknownErrorMessage(error: unknown): string {
  if (error instanceof Error)
    return error.message;
  return 'unknown error';
}

function questionOf(note: IncomingMrNote): { role: 'user'; author?: string; body: string } {
  const author = note.author;
  return {
    role: 'user',
    ...(isPresent(author)
      ? { author }
      : {}),
    body: note.body,
  };
}

function commandMeta(input: AssistantInput) {
  const noteId = input.note.noteId;
  const discussionId = input.discussionId;
  const ackNoteId = input.ackNoteId;
  return {
    ...(isPresent(noteId)
      ? { noteId }
      : {}),
    ...(isPresent(discussionId)
      ? { discussionId }
      : {}),
    ...(isPresent(ackNoteId)
      ? { ackNoteId }
      : {}),
  };
}

function describeRequest(commandId: string, input: AssistantInput): DispatchRequest<'describe'> {
  return {
    kind: 'describe',
    commandId,
    projectId: input.note.projectId,
    mrIid: input.note.mrIid,
    policy: input.policy,
    payload: { request: questionOf(input.note), thread: input.thread },
    meta: commandMeta(input),
  };
}

function replyRequest(
  commandId: string,
  input: AssistantInput,
  channel: 'thread' | 'root',
): DispatchRequest<'reply'> {
  const discussionId = input.discussionId;
  return {
    kind: 'reply',
    commandId,
    projectId: input.note.projectId,
    mrIid: input.note.mrIid,
    policy: input.policy,
    payload: {
      channel,
      ...(input.routing && { routing: input.routing }),
      ...(isPresent(discussionId)
        ? { discussionId }
        : {}),
      question: questionOf(input.note),
      thread: input.thread,
    },
    meta: commandMeta(input),
  };
}

export function createAssistantDispatch(deps: {
  dispatcher: CommandDispatcher;
  logger: CoreLogger;
  clock: Clock;
}): AssistantDispatch {
  return async (input) => {
    const now = deps.clock.now();
    const kind = input.channel === 'rewrite-description'
      ? 'describe'
      : 'reply';
    const commandId = noteCommandId(
      kind,
      input.note.projectId,
      input.note.mrIid,
      input.note.noteId,
      now,
    );
    try {
      const outcome = await dispatchNote(deps.dispatcher, commandId, input);
      return finish(deps.logger, input, kind, commandId, outcome);
    } catch (error) {
      deps.logger.error('assistant.dispatch_failed', {
        command_id: commandId,
        message: unknownErrorMessage(error),
      });
      return 'dispatched';
    }
  };
}

function dispatchNote(
  dispatcher: CommandDispatcher,
  commandId: string,
  input: AssistantInput,
): Promise<DispatchOutcome> {
  if (input.channel === 'rewrite-description')
    return dispatcher.dispatch(describeRequest(commandId, input));

  return dispatcher.dispatch(replyRequest(commandId, input, input.channel));
}

function finish(
  logger: CoreLogger,
  input: AssistantInput,
  kind: 'describe' | 'reply',
  commandId: string,
  outcome: DispatchOutcome,
): 'dispatched' | 'skipped' {
  if (outcome === 'no-diff-refs') {
    logger.warn('assistant.dispatch_skipped', {
      project_id: input.note.projectId,
      mr_iid: input.note.mrIid,
      kind,
    });
    return 'skipped';
  }

  if (outcome === 'bus-unavailable') {
    logger.error('assistant.dispatch_failed', { command_id: commandId, message: outcome });
    return 'dispatched';
  }

  return 'dispatched';
}
