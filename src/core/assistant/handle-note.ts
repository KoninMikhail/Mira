import { classifyNote, type ChatOpsCommand, type ClassifyNoteInput } from '../chatops/index.ts';
/**
 * Note-hook dispatcher: whitelist ChatOps commands, otherwise send the note
 * to the worker.
 */
import type { AssistantChannel, AssistantDispatch } from '../dispatch/index.ts';
import type { ReviewJob } from '../domain/index.ts';
import type { ProjectPolicy } from '../policy/index.ts';
import type { IgnoreStore, MrDiscussion, VcsWriter } from '../ports/index.ts';
import { threadMessages } from './thread-messages.ts';

export interface HandleMrNoteLogger {
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}

/** Note Hook fields the dispatcher needs (entrypoint maps the webhook here). */
export interface IncomingMrNote {
  projectId: string;
  mrIid: number;
  headSha: string;
  body: string;
  action: string;
  system: boolean;
  noteId?: number;
  discussionId?: string;
  author?: string;
}

export interface HandleMrNoteDeps {
  enqueueReview: (job: ReviewJob) => Promise<unknown>;
  ignoreStore: IgnoreStore;
  writer: VcsWriter;
  resolvePolicy: (projectId: string) => ProjectPolicy;
  logger: HandleMrNoteLogger;
  now: () => Date;
  botUsername?: string;
  /** Sends chat and description requests to the worker. */
  assistantDispatch: AssistantDispatch;
}

export const DESCRIPTION_UPDATED_REPLY =
  'Переписала описание MR. Открой шапку запроса — если надо иначе, скажи.';

/**
 * Handle one MR note. Commands enqueue or mute; chat and description rewrites
 * go to the worker.
 */
export async function handleMrNote(note: IncomingMrNote, deps: HandleMrNoteDeps): Promise<void> {
  const discussion = await loadDiscussion(note, deps);
  const classifyInput: ClassifyNoteInput = {
    body: note.body,
    system: note.system,
    action: note.action,
  };

  if (discussion)
    classifyInput.discussion = discussion;

  if (note.author !== undefined)
    classifyInput.author = note.author;

  if (deps.botUsername !== undefined)
    classifyInput.botUsername = deps.botUsername;

  const intent = classifyNote(classifyInput);

  if (intent.kind === 'skip')
    return;

  if (intent.kind === 'command') {
    await dispatchCommand(note, intent.command, discussion, deps);
    return;
  }

  await dispatchAssistant(note, intent.channel, discussion, deps);
}

async function loadDiscussion(
  note: IncomingMrNote,
  deps: HandleMrNoteDeps,
): Promise<MrDiscussion | undefined> {
  if (note.discussionId === undefined)
    return undefined;

  try {
    return await deps.writer.getDiscussion(note.projectId, note.mrIid, note.discussionId);
  } catch (cause) {
    deps.logger.warn('assistant.discussion.missing', {
      project_id: note.projectId,
      mr_iid: note.mrIid,
      discussion_id: note.discussionId,
      error: cause instanceof Error
        ? cause.message
        : String(cause),
    });

    return undefined;
  }
}

async function dispatchCommand(
  note: IncomingMrNote,
  command: ChatOpsCommand,
  discussion: MrDiscussion | undefined,
  deps: HandleMrNoteDeps,
): Promise<void> {
  if (command.kind === 'ignore') {
    await deps.ignoreStore.ignore(note.projectId, note.mrIid, command.fingerprint);

    deps.logger.info('chatops.ignore', {
      project_id: note.projectId,
      mr_iid: note.mrIid,
      fingerprint: command.fingerprint,
    });

    return;
  }

  if (command.kind === 'rewrite-description') {
    await dispatchAssistant(note, 'rewrite-description', discussion, deps);
    return;
  }

  if (note.headSha === '')
    return;

  await deps.enqueueReview({
    projectId: note.projectId,
    mrIid: note.mrIid,
    headSha: note.headSha,
    trigger: 'chatops',
    enqueuedAt: deps.now().toISOString(),
  });

  deps.logger.info('chatops.review', {
    project_id: note.projectId,
    mr_iid: note.mrIid,
    head_sha: note.headSha,
    full: command.full,
  });
}

async function dispatchAssistant(
  note: IncomingMrNote,
  channel: AssistantChannel,
  discussion: MrDiscussion | undefined,
  deps: HandleMrNoteDeps,
): Promise<void> {
  if (note.headSha === '')
    return;

  try {
    const thread = discussion
      ? threadMessages(discussion, deps.botUsername)
      : [];
    const discussionId = note.discussionId ?? discussion?.id;
    await deps.assistantDispatch({
      note,
      channel,
      thread,
      discussionId,
      policy: deps.resolvePolicy(note.projectId),
    });
  } catch (cause) {
    deps.logger.error('assistant.failed', {
      project_id: note.projectId,
      mr_iid: note.mrIid,
      channel,
      error: cause instanceof Error
        ? cause.message
        : String(cause),
    });
  }
}
