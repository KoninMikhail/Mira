/**
 * Maps a thrown value to the failure carried on a worker result. Every message
 * is redacted and capped before it leaves the process.
 */
import {
  ContractError,
  type FailureClass,
  type FailureCode,
  type WorkerFailure,
} from '../../contracts/worker/index.ts';
import { isPresent } from '../../shared/lib/guards/index.ts';
import { LlmError, WorkspaceError, type LlmErrorCode } from '../ports/index.ts';
import { classifyUnavailableMessage } from './classify-unavailable-message.ts';
import { HandlerFailure } from './handler.ts';
import { redactMessage } from './redact-message.ts';

const LLM_FAILURE: Record<LlmErrorCode, { class: FailureClass; code: FailureCode }> = {
  auth: { class: 'permanent', code: 'auth' },
  model: { class: 'permanent', code: 'model' },
  network: { class: 'transient', code: 'network' },
  timeout: { class: 'transient', code: 'timeout' },
  'rate-limit': { class: 'transient', code: 'rate-limit' },
  output: { class: 'transient', code: 'output' },
  refused: { class: 'permanent', code: 'output' },
  truncated: { class: 'permanent', code: 'output' },
  aborted: { class: 'deadline', code: 'timeout' },
  internal: { class: 'transient', code: 'internal' },
};

const UNAVAILABLE: Record<
  'auth' | 'model' | 'network' | 'output',
  { class: FailureClass; code: FailureCode }
> = {
  auth: { class: 'permanent', code: 'auth' },
  model: { class: 'permanent', code: 'model' },
  network: { class: 'transient', code: 'network' },
  output: { class: 'transient', code: 'output' },
};

function failure(failureClass: FailureClass, code: FailureCode, message: string): WorkerFailure {
  return { class: failureClass, code, message: redactMessage(message) };
}

function workspaceFailure(error: WorkspaceError): WorkerFailure {
  if (error.code === 'missing-sha')
    return failure('stale-input', 'checkout', error.message);
  if (error.code === 'aborted')
    return failure('deadline', 'timeout', error.message);
  return failure('transient', 'checkout', error.message);
}

export function classifyError(
  error: unknown,
  context: { deadlineExpired: boolean },
): WorkerFailure {
  if (context.deadlineExpired)
    return failure('deadline', 'timeout', 'deadline passed during execution');
  if (error instanceof HandlerFailure)
    return failure(error.failure.class, error.failure.code, error.failure.message);
  if (error instanceof ContractError)
    return failure('invalid-command', 'invalid', error.message);
  if (error instanceof WorkspaceError)
    return workspaceFailure(error);
  if (error instanceof LlmError)
    return llmFailure(error);
  if (error instanceof Error)
    return unavailableFailure(error);
  return failure('transient', 'internal', String(error));
}

function llmFailure(error: LlmError): WorkerFailure {
  const mapped = LLM_FAILURE[error.code];
  if (!isPresent(mapped))
    return failure('transient', 'internal', error.message);
  return failure(mapped.class, mapped.code, error.message);
}

function unavailableFailure(error: Error): WorkerFailure {
  const mapped = UNAVAILABLE[classifyUnavailableMessage(error.message)];
  if (!isPresent(mapped))
    return failure('transient', 'output', error.message);
  return failure(mapped.class, mapped.code, error.message);
}
