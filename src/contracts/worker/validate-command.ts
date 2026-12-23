import { isPresent } from '../../shared/lib/guards/index.ts';
import { asRecord } from './as-record.ts';
import { CHAT_CONTEXTS, CHAT_INTENTS } from './chat-intents.ts';
import { checkHeader } from './check-header.ts';
import { ROUTE_NAME_PATTERN, WORKER_SCHEMA_VERSION } from './constants.ts';
import { ContractError } from './contract-error.ts';
import { optString } from './opt-string.ts';
import { reqArray } from './req-array.ts';
import { reqBool } from './req-bool.ts';
import { reqEnum } from './req-enum.ts';
import { reqInt } from './req-int.ts';
import { reqIso } from './req-iso.ts';
import { reqStringArray } from './req-string-array.ts';
import { reqString } from './req-string.ts';
import type {
  ChangedFile,
  CiContext,
  CiFailure,
  CiReviewStatus,
  MrSnapshot,
  PayloadByKind,
  PolicySnapshot,
  RepoRef,
  ReviewLocale,
  ReviewPayload,
  Strictness,
  TargetRef,
  ThreadMessage,
  TriggerKind,
  WorkerCommand,
  WorkerKind,
} from './types.ts';

const HTTP_URL_PATTERN = /^https?:\/\/[^@\s]+$/;

const TRIGGERS = [
  'open',
  'ready',
  'push',
  'reopen',
  'chatops',
  'poll',
  'manual',
] as const satisfies readonly TriggerKind[];

const MODES = ['standard', 'full'] as const satisfies ReadonlyArray<ReviewPayload['mode']>;

const CHANNELS = ['thread', 'root'] as const;

const ROLES = ['mira', 'user'] as const;

const STRICTNESS = ['strict', 'balanced', 'lenient'] as const satisfies readonly Strictness[];

const LOCALES = ['ru', 'en'] as const satisfies readonly ReviewLocale[];

const CI_STATUSES = [
  'green',
  'red',
  'none',
  'timeout',
] as const satisfies readonly CiReviewStatus[];

function readChangedFile(value: unknown, path: string): ChangedFile {
  const record = asRecord(value, path);
  const file: ChangedFile = {
    path: reqString(record, 'path', path),
    isBinary: reqBool(record, 'isBinary', path),
    isNew: reqBool(record, 'isNew', path),
    isDeleted: reqBool(record, 'isDeleted', path),
  };
  const oldPath = optString(record, 'oldPath', path);
  if (isPresent(oldPath))
    file.oldPath = oldPath;
  return file;
}

function readTarget(record: Record<string, unknown>): TargetRef {
  const target = asRecord(record['target'], 'target');
  return {
    projectId: reqString(target, 'projectId', 'target', { nonEmpty: true }),
    projectPath: reqString(target, 'projectPath', 'target', { nonEmpty: true }),
    mrIid: reqInt(target, 'mrIid', 'target', { min: 1 }),
    headSha: reqString(target, 'headSha', 'target', { nonEmpty: true }),
  };
}

function readRepo(record: Record<string, unknown>, headSha: string): RepoRef {
  const repo = asRecord(record['repo'], 'repo');
  const httpUrl = reqString(repo, 'httpUrl', 'repo', { nonEmpty: true, pattern: HTTP_URL_PATTERN });
  const diffRefs = asRecord(repo['diffRefs'], 'repo.diffRefs');
  const diffHead = reqString(diffRefs, 'headSha', 'repo.diffRefs', { nonEmpty: true });
  if (diffHead !== headSha)
    throw new ContractError(
      'malformed',
      'repo.diffRefs.headSha must equal target.headSha',
      'repo.diffRefs.headSha',
    );
  return {
    httpUrl,
    diffRefs: {
      baseSha: reqString(diffRefs, 'baseSha', 'repo.diffRefs', { nonEmpty: true }),
      startSha: reqString(diffRefs, 'startSha', 'repo.diffRefs', { nonEmpty: true }),
      headSha: diffHead,
    },
    sourceBranch: reqString(repo, 'sourceBranch', 'repo', { nonEmpty: true }),
    targetBranch: reqString(repo, 'targetBranch', 'repo', { nonEmpty: true }),
  };
}

function readMr(record: Record<string, unknown>): MrSnapshot {
  const mr = asRecord(record['mr'], 'mr');
  const snapshot: MrSnapshot = {
    title: reqString(mr, 'title', 'mr'),
    description: reqString(mr, 'description', 'mr'),
    changedFiles: reqArray(mr, 'changedFiles', 'mr', readChangedFile),
  };
  const author = optString(mr, 'author', 'mr');
  if (isPresent(author))
    snapshot.author = author;
  return snapshot;
}

function readPolicy(record: Record<string, unknown>): PolicySnapshot {
  const policy = asRecord(record['policy'], 'policy');
  return {
    locale: reqEnum(policy, 'locale', 'policy', LOCALES),
    strictness: reqEnum(policy, 'strictness', 'policy', STRICTNESS),
    ignoredGlobs: reqStringArray(policy, 'ignoredGlobs', 'policy'),
    maxFindings: reqInt(policy, 'maxFindings', 'policy', { min: 1 }),
  };
}

function readCiFailure(value: unknown, path: string): CiFailure {
  const record = asRecord(value, path);
  const failure: CiFailure = {
    jobName: reqString(record, 'jobName', path),
    status: reqString(record, 'status', path),
  };
  const excerpt = optString(record, 'excerpt', path);
  if (isPresent(excerpt))
    failure.excerpt = excerpt;
  return failure;
}

function readCi(value: unknown, path: string): CiContext {
  const record = asRecord(value, path);
  return {
    status: reqEnum(record, 'status', path, CI_STATUSES),
    failures: reqArray(record, 'failures', path, readCiFailure),
  };
}

function readOptionalCi(payload: Record<string, unknown>, path: string): CiContext | undefined {
  const absent = !Object.hasOwn(payload, 'ci') || !isPresent(payload['ci']);
  if (absent)
    return undefined;
  return readCi(payload['ci'], path);
}

function readThreadMessage(value: unknown, path: string): ThreadMessage {
  const record = asRecord(value, path);
  const message: ThreadMessage = {
    role: reqEnum(record, 'role', path, ROLES),
    body: reqString(record, 'body', path),
  };
  const author = optString(record, 'author', path);
  if (isPresent(author))
    message.author = author;
  return message;
}

function readReviewPayload(record: Record<string, unknown>): PayloadByKind['review'] {
  const payload = asRecord(record['payload'], 'payload');
  const review: PayloadByKind['review'] = {
    trigger: reqEnum(payload, 'trigger', 'payload', TRIGGERS),
    mode: reqEnum(payload, 'mode', 'payload', MODES),
  };
  const ci = readOptionalCi(payload, 'payload.ci');
  if (isPresent(ci))
    review.ci = ci;
  return review;
}

function readDescribePayload(record: Record<string, unknown>): PayloadByKind['describe'] {
  const payload = asRecord(record['payload'], 'payload');
  return {
    request: readThreadMessage(payload['request'], 'payload.request'),
    thread: reqArray(payload, 'thread', 'payload', readThreadMessage),
  };
}

function readReplyPayload(record: Record<string, unknown>): PayloadByKind['reply'] {
  const payload = asRecord(record['payload'], 'payload');
  const reply: PayloadByKind['reply'] = {
    channel: reqEnum(payload, 'channel', 'payload', CHANNELS),
    question: readThreadMessage(payload['question'], 'payload.question'),
    thread: reqArray(payload, 'thread', 'payload', readThreadMessage),
  };
  const discussionId = optString(payload, 'discussionId', 'payload');
  if (isPresent(discussionId))
    reply.discussionId = discussionId;
  const ci = readOptionalCi(payload, 'payload.ci');
  if (isPresent(ci))
    reply.ci = ci;
  if (payload['routing'] !== undefined) {
    const routing = asRecord(payload['routing'], 'payload.routing');
    const examples = reqArray(routing, 'examples', 'payload.routing', (entry, path) => {
      const item = asRecord(entry, path);
      const phrase = reqString(item, 'phrase', path);
      if (phrase.length > 120)
        throw new ContractError('malformed', 'intent example is too long', path);
      return { phrase, intent: reqEnum(item, 'intent', path, CHAT_INTENTS) };
    });
    if (examples.length > 8)
      throw new ContractError('malformed', 'too many intent examples', 'payload.routing.examples');
    reply.routing = {
      context: reqEnum(routing, 'context', 'payload.routing', CHAT_CONTEXTS),
      examples,
    };
  }
  return reply;
}

function readCommand(record: Record<string, unknown>, kind: WorkerKind): WorkerCommand {
  const issuedAt = reqIso(record, 'issuedAt', '');
  const deadlineAt = reqIso(record, 'deadlineAt', '');
  const deadlineMs = Date.parse(deadlineAt);
  const issuedMs = Date.parse(issuedAt);
  if (!(deadlineMs > issuedMs))
    throw new ContractError('malformed', 'deadlineAt must be later than issuedAt', 'deadlineAt');
  const target = readTarget(record);
  const shell = {
    schemaVersion: WORKER_SCHEMA_VERSION as typeof WORKER_SCHEMA_VERSION,
    commandId: reqString(record, 'commandId', '', { nonEmpty: true, max: 200 }),
    attempt: reqInt(record, 'attempt', '', { min: 1 }),
    issuedAt,
    deadlineAt,
    route: reqString(record, 'route', '', { pattern: ROUTE_NAME_PATTERN }),
    model: reqString(record, 'model', '', { nonEmpty: true }),
    target,
    repo: readRepo(record, target.headSha),
    mr: readMr(record),
    policy: readPolicy(record),
  };
  if (kind === 'review')
    return { ...shell, kind, payload: readReviewPayload(record) };
  if (kind === 'describe')
    return { ...shell, kind, payload: readDescribePayload(record) };
  return { ...shell, kind, payload: readReplyPayload(record) };
}

export function validateCommand(value: unknown): WorkerCommand {
  const record = asRecord(value, '');
  return readCommand(record, checkHeader(record));
}
