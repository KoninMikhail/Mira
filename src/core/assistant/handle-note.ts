/**
 * Only explicitly addressed notes can dispatch a command or assistant reply.
 * Live GitLab runs post a status note in the same thread first.
 */
import { isPresent } from '../../shared/lib/guards/index.ts';
import {
  classifyNote,
  composeChatStatus,
  mentionsMira,
  replyBody,
  statusBody,
  type ChatOpsCommand,
  type ChatQueuedKind,
  type ClassifyNoteInput,
} from '../chatops/index.ts';
import type { AssistantChannel, AssistantDispatch } from '../dispatch/index.ts';
import type { ReviewJob } from '../domain/index.ts';
import type { ReviewStatusQuery } from '../operator/index.ts';
import type { ProjectPolicy } from '../policy/index.ts';
import type {
  CommandLedger,
  IgnoreStore,
  MrDiscussion,
  Translator,
  VcsWriter,
} from '../ports/index.ts';
import { threadMessages } from './thread-messages.ts';
import { postChatStatus, updateChatStatus } from './write-chat-status.ts';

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
  /** Read-only inputs for `@mira status`. */
  reviewStatus: Pick<ReviewStatusQuery, 'listReviews'>;
  commandLedger: Pick<CommandLedger, 'listActive'>;
  writer: VcsWriter;
  resolvePolicy: (projectId: string) => ProjectPolicy;
  resolveModel: (projectId: string, policy: ProjectPolicy) => string;
  translator: Translator;
  logger: HandleMrNoteLogger;
  now: () => Date;
  botUsername?: string;
  /** `MIRA_PUBLISHER=gitlab`: post and edit ChatOps status notes. */
  publishReplies: boolean;
  /** Sends chat and description requests to the worker. */
  assistantDispatch: AssistantDispatch;
}

export const DESCRIPTION_UPDATED_REPLY =
  'Переписала описание MR. Открой шапку запроса — если надо иначе, скажи.';

const STATUS_ACTIVE_LIMIT = 20;

/**
 * Handle one MR note. Commands enqueue or mute; chat and description rewrites
 * go to the worker.
 */
export async function handleMrNote(note: IncomingMrNote, deps: HandleMrNoteDeps): Promise<void> {
  if (!mentionsMira(note.body))
    return;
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

  if (intent.kind === 'unknown') {
    await answerUnknown(note, discussion, deps);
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

function discussionIdOf(
  note: IncomingMrNote,
  discussion: MrDiscussion | undefined,
): string | undefined {
  return note.discussionId ?? discussion?.id;
}

function modelOf(note: IncomingMrNote, deps: HandleMrNoteDeps): string {
  const policy = deps.resolvePolicy(note.projectId);
  try {
    return deps.resolveModel(note.projectId, policy);
  } catch {
    return policy.model;
  }
}

async function postStatus(
  note: IncomingMrNote,
  discussion: MrDiscussion | undefined,
  deps: HandleMrNoteDeps,
  text: string,
): Promise<number | undefined> {
  const body = statusBody(text);
  if (!deps.publishReplies) {
    deps.logger.info('chatops.status.dry_run', {
      project_id: note.projectId,
      mr_iid: note.mrIid,
      body,
    });
    return undefined;
  }

  try {
    return await postChatStatus(deps.writer, {
      projectId: note.projectId,
      mrIid: note.mrIid,
      discussionId: discussionIdOf(note, discussion),
      body,
    });
  } catch (cause) {
    deps.logger.error('chatops.status.post_failed', {
      project_id: note.projectId,
      mr_iid: note.mrIid,
      error: cause instanceof Error
        ? cause.message
        : String(cause),
    });
    return undefined;
  }
}

async function postChatAnswer(
  note: IncomingMrNote,
  discussion: MrDiscussion | undefined,
  deps: HandleMrNoteDeps,
  text: string,
): Promise<void> {
  const body = replyBody(text);
  if (!deps.publishReplies) {
    deps.logger.info('chatops.answer.dry_run', {
      project_id: note.projectId,
      mr_iid: note.mrIid,
      body,
    });
    return;
  }

  try {
    await postChatStatus(deps.writer, {
      projectId: note.projectId,
      mrIid: note.mrIid,
      discussionId: discussionIdOf(note, discussion),
      body,
    });
  } catch (cause) {
    deps.logger.error('chatops.answer.post_failed', {
      project_id: note.projectId,
      mr_iid: note.mrIid,
      error: cause instanceof Error
        ? cause.message
        : String(cause),
    });
  }
}

async function answerStatus(
  note: IncomingMrNote,
  discussion: MrDiscussion | undefined,
  deps: HandleMrNoteDeps,
): Promise<void> {
  const policy = deps.resolvePolicy(note.projectId);
  try {
    const [reviews, active] = await Promise.all([
      deps.reviewStatus.listReviews({
        projectId: note.projectId,
        mrIid: note.mrIid,
        limit: 1,
      }),
      deps.commandLedger.listActive(note.projectId, note.mrIid, STATUS_ACTIVE_LIMIT),
    ]);
    const text = composeChatStatus(
      deps.translator,
      { kind: 'status', running: active.length, lastReview: reviews[0] },
      policy.locale,
    );
    await postChatAnswer(note, discussion, deps, text);
  } catch (cause) {
    deps.logger.error('chatops.status.failed', {
      project_id: note.projectId,
      mr_iid: note.mrIid,
      error: cause instanceof Error
        ? cause.message
        : String(cause),
    });
    await postChatAnswer(
      note,
      discussion,
      deps,
      composeChatStatus(
        deps.translator,
        { kind: 'error', error: 'generic', model: modelOf(note, deps) },
        policy.locale,
      ),
    );
  }
}

async function editStatus(
  note: IncomingMrNote,
  deps: HandleMrNoteDeps,
  ackNoteId: number | undefined,
  text: string,
): Promise<void> {
  if (!deps.publishReplies || !isPresent(ackNoteId))
    return;

  try {
    await updateChatStatus(deps.writer, {
      projectId: note.projectId,
      mrIid: note.mrIid,
      noteId: ackNoteId,
      body: statusBody(text),
    });
  } catch (cause) {
    deps.logger.error('chatops.status.edit_failed', {
      project_id: note.projectId,
      mr_iid: note.mrIid,
      note_id: ackNoteId,
      error: cause instanceof Error
        ? cause.message
        : String(cause),
    });
  }
}

function queuedText(note: IncomingMrNote, deps: HandleMrNoteDeps, task: ChatQueuedKind): string {
  const policy = deps.resolvePolicy(note.projectId);
  return composeChatStatus(
    deps.translator,
    { kind: 'queued', task, model: modelOf(note, deps) },
    policy.locale,
  );
}

async function answerUnknown(
  note: IncomingMrNote,
  discussion: MrDiscussion | undefined,
  deps: HandleMrNoteDeps,
): Promise<void> {
  const policy = deps.resolvePolicy(note.projectId);
  await postChatAnswer(
    note,
    discussion,
    deps,
    composeChatStatus(deps.translator, { kind: 'unknown' }, policy.locale),
  );

  deps.logger.info('chatops.unknown', {
    project_id: note.projectId,
    mr_iid: note.mrIid,
  });
}

async function dispatchCommand(
  note: IncomingMrNote,
  command: ChatOpsCommand,
  discussion: MrDiscussion | undefined,
  deps: HandleMrNoteDeps,
): Promise<void> {
  if (command.kind === 'ignore') {
    await deps.ignoreStore.ignore(note.projectId, note.mrIid, command.fingerprint);
    const policy = deps.resolvePolicy(note.projectId);
    await postStatus(
      note,
      discussion,
      deps,
      composeChatStatus(deps.translator, { kind: 'ignore' }, policy.locale),
    );

    deps.logger.info('chatops.ignore', {
      project_id: note.projectId,
      mr_iid: note.mrIid,
      fingerprint: command.fingerprint,
    });

    return;
  }

  if (command.kind === 'unignore') {
    await deps.ignoreStore.unignore(note.projectId, note.mrIid, command.fingerprint);
    const policy = deps.resolvePolicy(note.projectId);
    await postStatus(
      note,
      discussion,
      deps,
      composeChatStatus(deps.translator, { kind: 'unignore' }, policy.locale),
    );

    deps.logger.info('chatops.unignore', {
      project_id: note.projectId,
      mr_iid: note.mrIid,
      fingerprint: command.fingerprint,
    });

    return;
  }

  if (command.kind === 'help') {
    const policy = deps.resolvePolicy(note.projectId);
    await postChatAnswer(
      note,
      discussion,
      deps,
      composeChatStatus(deps.translator, { kind: 'help' }, policy.locale),
    );
    return;
  }

  if (command.kind === 'status') {
    await answerStatus(note, discussion, deps);
    return;
  }

  if (command.kind === 'rewrite-description') {
    await dispatchAssistant(note, 'rewrite-description', discussion, deps);
    return;
  }

  if (note.headSha === '')
    return;

  const ackNoteId = await postStatus(note, discussion, deps, queuedText(note, deps, 'review'));
  const discussionId = discussionIdOf(note, discussion);
  const accepted = await deps.enqueueReview({
    projectId: note.projectId,
    mrIid: note.mrIid,
    headSha: note.headSha,
    trigger: 'chatops',
    enqueuedAt: deps.now().toISOString(),
    ...(isPresent(ackNoteId)
      ? { ackNoteId }
      : {}),
    ...(isPresent(discussionId)
      ? { discussionId }
      : {}),
  });

  if (accepted === false) {
    const policy = deps.resolvePolicy(note.projectId);
    await editStatus(
      note,
      deps,
      ackNoteId,
      composeChatStatus(deps.translator, { kind: 'already-running' }, policy.locale),
    );
  }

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

  const task: ChatQueuedKind = channel === 'rewrite-description'
    ? 'rewrite'
    : 'reply';
  const thread = discussion
    ? threadMessages(discussion, deps.botUsername, note.noteId)
    : [];
  const position = discussion?.notes[0]?.position;
  let question = note;
  if (position && channel === 'thread') {
    const anchor =
      position.line === undefined
        ? position.path
        : `${position.path}:${String(position.line)}`;
    question = { ...note, body: `${note.body}\n\nOriginal discussion location: ${anchor}` };
  }
  const ackNoteId = await postStatus(note, discussion, deps, queuedText(note, deps, task));

  try {
    const discussionId = discussionIdOf(note, discussion);
    const outcome = await deps.assistantDispatch({
      note: question,
      channel,
      thread,
      discussionId,
      policy: deps.resolvePolicy(note.projectId),
      ...(isPresent(ackNoteId)
        ? { ackNoteId }
        : {}),
    });
    if (outcome === 'skipped') {
      const policy = deps.resolvePolicy(note.projectId);
      await editStatus(
        note,
        deps,
        ackNoteId,
        composeChatStatus(
          deps.translator,
          { kind: 'error', error: 'generic', model: modelOf(note, deps) },
          policy.locale,
        ),
      );
    }
  } catch (cause) {
    const policy = deps.resolvePolicy(note.projectId);
    await editStatus(
      note,
      deps,
      ackNoteId,
      composeChatStatus(
        deps.translator,
        { kind: 'error', error: 'generic', model: modelOf(note, deps) },
        policy.locale,
      ),
    );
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
