import { isPresent } from '../../shared/lib/guards/index.ts';
import { asRecord } from './as-record.ts';
import { CHAT_INTENTS } from './chat-intents.ts';
import { checkHeader } from './check-header.ts';
import { ROUTE_NAME_PATTERN, WORKER_SCHEMA_VERSION } from './constants.ts';
import { ContractError } from './contract-error.ts';
import { FAILURE_CLASSES } from './failure-classes.ts';
import { FAILURE_CODES } from './failure-codes.ts';
import { optEnum } from './opt-enum.ts';
import { optInt } from './opt-int.ts';
import { optString } from './opt-string.ts';
import { reqArray } from './req-array.ts';
import { reqEnum } from './req-enum.ts';
import { reqInt } from './req-int.ts';
import { reqIso } from './req-iso.ts';
import { reqStringArray } from './req-string-array.ts';
import { reqString } from './req-string.ts';
import type {
  AdapterInfo,
  Confidence,
  Finding,
  FindingCategory,
  OutputByKind,
  ReviewResult,
  Severity,
  TokenUsage,
  Verdict,
  WorkerFailure,
  WorkerKind,
  WorkerOutcome,
  WorkerResult,
  WorkerResultOf,
} from './types.ts';

const VERDICTS = ['ok', 'risks', 'blockers'] as const satisfies readonly Verdict[];

const SEVERITIES = ['critical', 'major', 'minor'] as const satisfies readonly Severity[];

const CATEGORIES = [
  'bug',
  'security',
  'perf',
  'requirements',
  'maintainability',
  'style',
] as const satisfies readonly FindingCategory[];

const CONFIDENCES = ['high', 'medium', 'low'] as const satisfies readonly Confidence[];

const OUTCOME_STATUSES = ['succeeded', 'failed'] as const;

function readFinding(value: unknown, path: string): Finding {
  const record = asRecord(value, path);
  const finding: Finding = {
    severity: reqEnum(record, 'severity', path, SEVERITIES),
    category: reqEnum(record, 'category', path, CATEGORIES),
    filePath: reqString(record, 'filePath', path, { nonEmpty: true }),
    message: reqString(record, 'message', path, { nonEmpty: true }),
  };
  const lineStart = optInt(record, 'lineStart', path, { min: 1 });
  if (isPresent(lineStart))
    finding.lineStart = lineStart;
  const lineEnd = optInt(record, 'lineEnd', path, { min: 1 });
  if (isPresent(lineEnd))
    finding.lineEnd = lineEnd;
  const rationale = optString(record, 'rationale', path);
  if (isPresent(rationale))
    finding.rationale = rationale;
  const suggestion = optString(record, 'suggestion', path);
  if (isPresent(suggestion))
    finding.suggestion = suggestion;
  const confidence = optEnum(record, 'confidence', path, CONFIDENCES);
  if (isPresent(confidence))
    finding.confidence = confidence;
  return finding;
}

function readReviewOutput(output: Record<string, unknown>): ReviewResult {
  const result: ReviewResult = {
    verdict: reqEnum(output, 'verdict', 'outcome.output', VERDICTS),
    summary: reqString(output, 'summary', 'outcome.output'),
    findings: reqArray(output, 'findings', 'outcome.output', readFinding),
  };
  const hasDegradations =
    Object.hasOwn(output, 'degradations') && isPresent(output['degradations']);
  if (hasDegradations)
    result.degradations = reqStringArray(output, 'degradations', 'outcome.output');
  return result;
}

function readOutput<K extends WorkerKind>(
  outcome: Record<string, unknown>,
  kind: K,
): OutputByKind[K] {
  const output = asRecord(outcome['output'], 'outcome.output');
  if (kind === 'review')
    return readReviewOutput(output) as OutputByKind[K];
  if (kind === 'describe')
    return { description: reqString(output, 'description', 'outcome.output') } as OutputByKind[K];
  const reply: OutputByKind['reply'] = { body: reqString(output, 'body', 'outcome.output') };
  if (output['decision'] !== undefined) {
    const path = 'outcome.output.decision';
    const item = asRecord(output['decision'], path);
    reply.decision = {
      intent: reqEnum(item, 'intent', path, CHAT_INTENTS),
      mode: reqEnum(item, 'mode', path, ['ask', 'run'] as const),
    };
  }
  return reply as OutputByKind[K];
}

function readFailure(outcome: Record<string, unknown>): WorkerFailure {
  const failure = asRecord(outcome['failure'], 'outcome.failure');
  return {
    class: reqEnum(failure, 'class', 'outcome.failure', FAILURE_CLASSES),
    code: reqEnum(failure, 'code', 'outcome.failure', FAILURE_CODES),
    message: reqString(failure, 'message', 'outcome.failure', { max: 400 }),
  };
}

function readOutcome<K extends WorkerKind>(
  record: Record<string, unknown>,
  kind: K,
): WorkerOutcome<OutputByKind[K]> {
  const outcome = asRecord(record['outcome'], 'outcome');
  const status = reqEnum(outcome, 'status', 'outcome', OUTCOME_STATUSES);
  if (status === 'failed')
    return { status, failure: readFailure(outcome) };
  return {
    status,
    output: readOutput(outcome, kind),
    degradations: reqStringArray(outcome, 'degradations', 'outcome'),
  };
}

function readResultRoute(record: Record<string, unknown>, outcome: WorkerOutcome<unknown>): string {
  const route = reqString(record, 'route', '');
  const invalidCommand = outcome.status === 'failed' && outcome.failure.class === 'invalid-command';
  if (invalidCommand && route === '')
    return route;
  if (!ROUTE_NAME_PATTERN.test(route))
    throw new ContractError('malformed', 'route must match the route name pattern', 'route');
  return route;
}

function readAdapter(record: Record<string, unknown>): AdapterInfo {
  const adapter = asRecord(record['adapter'], 'adapter');
  return {
    name: reqString(adapter, 'name', 'adapter', { nonEmpty: true }),
    version: reqString(adapter, 'version', 'adapter', { nonEmpty: true }),
  };
}

function readUsage(record: Record<string, unknown>): TokenUsage | undefined {
  const absent = !Object.hasOwn(record, 'usage') || !isPresent(record['usage']);
  if (absent)
    return undefined;
  const usage = asRecord(record['usage'], 'usage');
  const parsed: TokenUsage = {
    inputTokens: reqInt(usage, 'inputTokens', 'usage', { min: 0 }),
    outputTokens: reqInt(usage, 'outputTokens', 'usage', { min: 0 }),
    totalTokens: reqInt(usage, 'totalTokens', 'usage', { min: 0 }),
  };
  const cacheReadTokens = optInt(usage, 'cacheReadTokens', 'usage', { min: 0 });
  if (isPresent(cacheReadTokens))
    parsed.cacheReadTokens = cacheReadTokens;
  const cacheWriteTokens = optInt(usage, 'cacheWriteTokens', 'usage', { min: 0 });
  if (isPresent(cacheWriteTokens))
    parsed.cacheWriteTokens = cacheWriteTokens;
  const reasoningTokens = optInt(usage, 'reasoningTokens', 'usage', { min: 0 });
  if (isPresent(reasoningTokens))
    parsed.reasoningTokens = reasoningTokens;
  return parsed;
}

function readResult<K extends WorkerKind>(
  record: Record<string, unknown>,
  kind: K,
): WorkerResultOf<K> {
  const outcome = readOutcome(record, kind);
  const result: WorkerResultOf<K> = {
    schemaVersion: WORKER_SCHEMA_VERSION,
    kind,
    commandId: reqString(record, 'commandId', '', { nonEmpty: true, max: 200 }),
    attempt: reqInt(record, 'attempt', '', { min: 1 }),
    route: readResultRoute(record, outcome),
    model: reqString(record, 'model', ''),
    headSha: reqString(record, 'headSha', ''),
    workerId: reqString(record, 'workerId', '', { nonEmpty: true }),
    startedAt: reqIso(record, 'startedAt', ''),
    finishedAt: reqIso(record, 'finishedAt', ''),
    adapter: readAdapter(record),
    harnessRevision: reqString(record, 'harnessRevision', ''),
    outcome,
  };
  const usage = readUsage(record);
  if (isPresent(usage))
    result.usage = usage;
  return result;
}

export function validateResult(value: unknown): WorkerResult {
  const record = asRecord(value, '');
  const kind = checkHeader(record);
  if (kind === 'review')
    return readResult(record, kind);
  if (kind === 'describe')
    return readResult(record, kind);
  return readResult(record, kind);
}
