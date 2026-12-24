/**
 * Only explicitly addressed notes can dispatch a command or assistant reply.
 * Live GitLab runs post a status note in the same thread first.
 */
import {
  isAnswerIntent,
  type IntentRouting,
  type ReplyOutput,
} from '../../contracts/worker/index.ts';
import { errorMessage } from '../../shared/lib/errors/index.ts';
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
  CommandRecord,
  IgnoreStore,
  IntentMemory,
  MrDiscussion,
  Translator,
  VcsCiReader,
  VcsWriter,
} from '../ports/index.ts';
import { intentTurn, proposeIntent, startIntent, type IntentPlan } from './intent-turn.ts';
import { pipelineAnswer } from './pipeline-answer.ts';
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
  intentMemory?: IntentMemory;
  onIntentRoute?: (source: 'command' | 'project' | 'dictionary' | 'typo' | 'classifier') => void;
  onIntentFeedback?: (outcome: 'accepted' | 'rejected' | 'cancelled') => void;
  ciReader?: VcsCiReader;
  /** Reuse the routing acknowledgement for the selected tool. */
  reuseAck?: number;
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

  const turn = intentTurn(note);
  const memory = deps.intentMemory;
  const canRoute = memory && turn && deps.publishReplies;
  const missingDiscussion = note.discussionId !== undefined && !discussion;
  if (canRoute) {
    if (intent.kind === 'chat' && !missingDiscussion) {
      const plan = await startIntent(note, discussion, deps, memory, turn);
      await executePlan(note, discussion, deps, plan);
      return;
    }
    // Even a failed lookup supersedes a pending question and must not reply twice.
    const previous = await memory.advance(turn, deps.now());
    if (previous === 'duplicate')
      return;
  }

  if (intent.kind === 'command') {
    deps.onIntentRoute?.('command');
    await dispatchCommand(note, intent.command, discussion, deps);
    return;
  }

  if (intent.kind === 'unknown') {
    await answerUnknown(note, discussion, deps);
    return;
  }

  if (missingDiscussion) {
    const { locale } = deps.resolvePolicy(note.projectId);
    const text = deps.translator.text(locale, 'chatops', 'discussionUnavailable');
    return postChatAnswer(note, discussion, deps, text);
  }

  await dispatchAssistant(note, intent.channel, discussion, deps);
}

function intentText(note: IncomingMrNote, deps: HandleMrNoteDeps, key: string): string {
  const locale = deps.resolvePolicy(note.projectId).locale;
  const copy = (suffix: string) => deps.translator.text(locale, 'chatops', `intent.${suffix}`);
  return key.startsWith('ask.')
    ? `${copy(key)} ${copy('confirm')}`
    : copy(key);
}

async function executePlan(
  note: IncomingMrNote,
  discussion: MrDiscussion | undefined,
  deps: HandleMrNoteDeps,
  plan: IntentPlan,
): Promise<void> {
  const channel = discussion && !discussion.individualNote
    ? 'thread'
    : 'root';
  if (plan.kind === 'skip')
    return;
  if (plan.kind === 'continue')
    return dispatchAssistant(note, channel, discussion, deps);
  if (plan.kind === 'notice')
    return postChatAnswer(note, discussion, deps, intentText(note, deps, plan.key));
  if (plan.kind === 'classify')
    return dispatchAssistant(note, channel, discussion, deps, plan.routing);
  if (plan.kind === 'known') {
    const ack = await postStatus(note, discussion, deps, intentText(note, deps, 'routing'));
    if (!ack)
      return;
    const next = await proposeIntent(note, discussion, deps, plan.context, plan.decision, ack);
    return executePlan(note, discussion, { ...deps, reuseAck: ack }, next);
  }
  const { intent } = plan;
  if (isAnswerIntent(intent))
    return dispatchAssistant(note, channel, discussion, deps);
  if (intent === 'pipeline_status')
    return postChatAnswer(note, discussion, deps, await pipelineAnswer(note, deps));
  if (intent === 'review' || intent === 'full_review')
    return dispatchCommand(
      note,
      { kind: 'review', full: intent === 'full_review' },
      discussion,
      deps,
    );
  if (intent === 'describe')
    return dispatchCommand(note, { kind: 'rewrite-description' }, discussion, deps);
  if (intent === 'status' || intent === 'help')
    return dispatchCommand(note, { kind: intent }, discussion, deps);
  const mute = intent === 'ignore' || intent === 'unignore';
  if (mute && plan.fingerprint)
    return dispatchCommand(note, { kind: intent, fingerprint: plan.fingerprint }, discussion, deps);
}

/** Resume only an opted-in reply. Addresses come from the ledger, never the model. */
export async function handleIntentResult(
  record: CommandRecord,
  output: ReplyOutput,
  deps: HandleMrNoteDeps,
): Promise<void> {
  const { command, meta } = record;
  if (command.kind !== 'reply' || !deps.publishReplies)
    return;
  if (!command.payload.routing || !output.decision)
    return;
  const { question, routing } = command.payload;
  const { noteId, discussionId, ackNoteId } = meta;
  const author = question.author;
  const identified = noteId && discussionId && ackNoteId && author;
  if (!identified)
    return;
  const note: IncomingMrNote = {
    projectId: record.projectId,
    mrIid: record.mrIid,
    headSha: record.headSha,
    noteId,
    discussionId,
    action: 'create',
    system: false,
    author,
    body: question.body.replace(/\n\nOriginal discussion location: [^\n]*$/u, ''),
  };
  const discussion = await loadDiscussion(note, deps);
  const next = await proposeIntent(
    note,
    discussion,
    deps,
    routing.context,
    output.decision,
    ackNoteId,
  );
  const resumed = { ...deps, reuseAck: ackNoteId };
  if (isAnswerIntent(output.decision.intent))
    return postChatAnswer(note, discussion, resumed, output.body);
  await executePlan(note, discussion, resumed, next);
}

async function loadDiscussion(
  note: IncomingMrNote,
  deps: HandleMrNoteDeps,
): Promise<MrDiscussion | undefined> {
  if (note.discussionId === undefined)
    return undefined;

  for (let attempt = 1; attempt <= 2; attempt++)
    try {
      return await deps.writer.getDiscussion(note.projectId, note.mrIid, note.discussionId);
    } catch (cause) {
      deps.logger.warn(
        attempt === 1
          ? 'assistant.discussion.retry'
          : 'assistant.discussion.missing',
        {
          project_id: note.projectId,
          mr_iid: note.mrIid,
          discussion_id: note.discussionId,
          note_id: note.noteId,
          error: errorMessage(cause),
        },
      );
    }
  return undefined;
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
    if (deps.reuseAck) {
      await deps.writer.updateNote(note.projectId, note.mrIid, deps.reuseAck, body);
      return deps.reuseAck;
    }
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
    if (deps.reuseAck) {
      await deps.writer.updateNote(note.projectId, note.mrIid, deps.reuseAck, body);
      return;
    }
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
      {
        kind: 'status',
        running: active.filter((row) => !deps.reuseAck || row.meta.ackNoteId !== deps.reuseAck)
          .length,
        lastReview: reviews[0],
      },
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
    ...(command.full && { full: true }),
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
  routing?: IntentRouting,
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
  const status = routing
    ? intentText(note, deps, 'routing')
    : queuedText(note, deps, task);
  const ackNoteId = await postStatus(note, discussion, deps, status);

  try {
    const discussionId = discussionIdOf(note, discussion);
    const outcome = await deps.assistantDispatch({
      note: question,
      ...(routing && ackNoteId && { routing }),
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
