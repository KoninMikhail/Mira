import type { MrWebhookEvent, NoteWebhookEvent, WebhookEvent } from './webhook-event.ts';

/**
 * Parse a GitLab webhook into a normalized event. Returns `undefined` for
 * unsupported event types, non-MR notes, or malformed payloads (never throws).
 */
export function parseWebhookEvent(
  eventHeader: string | undefined,
  payload: unknown,
): WebhookEvent | undefined {
  if (payload === null || typeof payload !== 'object')
    return undefined;

  const root = payload as Record<string, unknown>;

  if (eventHeader === 'Merge Request Hook' && root['object_kind'] === 'merge_request')
    return parseMrHook(root);

  if (eventHeader === 'Pipeline Hook' && root['object_kind'] === 'pipeline')
    return parsePipelineHook(root);

  if (eventHeader === 'Note Hook' && root['object_kind'] === 'note')
    return parseNoteHook(root);

  return undefined;
}

function parsePipelineHook(root: Record<string, unknown>): WebhookEvent | undefined {
  const project = asRecord(root['project']);
  const attrs = asRecord(root['object_attributes']);
  const projectId = project && projectIdOf(project);
  const headSha = attrs?.['sha'];
  const mrIid = asRecord(root['merge_request'])?.['iid'];
  if (!projectId || typeof attrs?.['status'] !== 'string')
    return undefined;
  if (typeof headSha !== 'string' || !headSha)
    return undefined;
  if (mrIid === undefined)
    return { kind: 'pipeline', projectId, headSha };
  if (typeof mrIid !== 'number' || !Number.isSafeInteger(mrIid))
    return undefined;
  if (mrIid < 1)
    return undefined;
  return { kind: 'pipeline', projectId, headSha, mrIid };
}

function parseMrHook(root: Record<string, unknown>): MrWebhookEvent | undefined {
  const project = asRecord(root['project']);
  const attrs = asRecord(root['object_attributes']);

  if (!project || !attrs)
    return undefined;

  const mrIid = attrs['iid'];
  const action = attrs['action'];
  const lastCommit = asRecord(attrs['last_commit']);

  if (typeof mrIid !== 'number' || typeof action !== 'string')
    return undefined;

  if (!lastCommit)
    return undefined;

  const headSha = lastCommit['id'];

  if (typeof headSha !== 'string')
    return undefined;

  const projectId = projectIdOf(project);

  if (projectId === undefined)
    return undefined;

  const draftChange = asRecord(asRecord(root['changes'])?.['draft']);

  return {
    kind: 'mr',
    projectId,
    mrIid,
    headSha,
    action,
    isDraft: attrs['work_in_progress'] === true,
    draftTransition: draftChange?.['previous'] === true && draftChange?.['current'] === false,
    hasNewCommits: attrs['oldrev'] !== undefined,
  };
}

function parseNoteHook(root: Record<string, unknown>): NoteWebhookEvent | undefined {
  const attrs = asRecord(root['object_attributes']);
  const mergeRequest = asRecord(root['merge_request']);
  const project = asRecord(root['project']);

  if (!attrs || !mergeRequest)
    return undefined;

  if (!project)
    return undefined;

  if (attrs['noteable_type'] !== 'MergeRequest')
    return undefined;

  const mrIid = mergeRequest['iid'];
  const lastCommit = asRecord(mergeRequest['last_commit']);
  const body = attrs['note'];

  if (typeof mrIid !== 'number' || !lastCommit)
    return undefined;

  if (typeof body !== 'string')
    return undefined;

  const headSha = lastCommit['id'];

  if (typeof headSha !== 'string')
    return undefined;

  const projectId = projectIdOf(project);

  if (projectId === undefined)
    return undefined;

  const user = asRecord(root['user']);
  const username = user?.['username'];
  const actionRaw = attrs['action'];
  const action = typeof actionRaw === 'string' && actionRaw !== ''
    ? actionRaw
    : 'create';
  const event: NoteWebhookEvent = {
    kind: 'note',
    projectId,
    mrIid,
    headSha,
    body,
    action,
    system: attrs['system'] === true,
  };
  const noteId = attrs['id'];

  if (typeof noteId === 'number')
    event.noteId = noteId;

  const discussionId = attrs['discussion_id'];

  if (typeof discussionId === 'string' && discussionId !== '')
    event.discussionId = discussionId;

  if (typeof username === 'string')
    event.author = username;

  return event;
}

function projectIdOf(project: Record<string, unknown>): string | undefined {
  const pathNs = project['path_with_namespace'];

  if (typeof pathNs === 'string')
    return pathNs;

  const id = project['id'];
  return typeof id === 'number'
    ? String(id)
    : undefined;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (value !== null && typeof value === 'object')
    return value as Record<string, unknown>;

  return undefined;
}
