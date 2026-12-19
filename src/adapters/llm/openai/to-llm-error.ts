/**
 * Maps OpenAI SDK failures onto `LlmError`. Every message is redacted with the
 * key from the request that failed and capped at 4000 characters of detail.
 */
import OpenAI, { type APIConnectionError, type APIError } from 'openai';

import { LlmError, type LlmErrorCode } from '../../../worker/ports/llm.ts';
import { redactSecrets } from '../redact.ts';

/** Copied verbatim from `src/core/unavailable-review.ts`. */
const MODEL_ERROR =
  /cannot use this model|rejected model|unknown model|model .* not (available|found)/i;

const DETAIL_MAX = 4000;

export function toLlmError(
  error: unknown,
  context: { secret: string; aborted: boolean },
): LlmError {
  if (context.aborted || error instanceof OpenAI.APIUserAbortError)
    return new LlmError('aborted', 'LLM request aborted', { cause: error });
  if (error instanceof OpenAI.APIConnectionTimeoutError)
    return new LlmError('timeout', 'LLM request timed out', { cause: error });
  if (error instanceof OpenAI.APIConnectionError)
    return connectionFailure(error, context.secret);
  if (error instanceof OpenAI.APIError)
    return fromApiError(error, context.secret);
  return new LlmError('internal', detailOf(errorText(error), context.secret), { cause: error });
}

function connectionFailure(error: APIConnectionError, secret: string): LlmError {
  return new LlmError('network', `LLM connection failed: ${detailOf(error.message, secret)}`, {
    cause: error,
  });
}

function fromApiError(error: APIError, secret: string): LlmError {
  const status = error.status;
  const detail = detailOf(error.message, secret);
  if (typeof status !== 'number')
    return new LlmError('internal', detail, { cause: error });
  const code = codeForStatus(status, error.message);
  if (code === 'internal')
    return new LlmError('internal', detail, { status, cause: error });
  const prefix =
    code === 'auth'
      ? `LLM rejected api key: status code ${String(status)}`
      : `LLM request failed: status code ${String(status)}`;
  return new LlmError(code, withDetail(prefix, detail), { status, cause: error });
}

function codeForStatus(status: number, message: string): LlmErrorCode {
  if (status === 401 || status === 403)
    return 'auth';
  if (isModelStatus(status, message))
    return 'model';
  if (status === 429)
    return 'rate-limit';
  if (status >= 500)
    return 'network';
  if (status >= 400)
    return 'output';
  return 'internal';
}

function isModelStatus(status: number, message: string): boolean {
  if (status === 404)
    return true;
  return status >= 400 && status < 500 && MODEL_ERROR.test(message);
}

function errorText(error: unknown): string {
  if (error instanceof Error)
    return error.message;
  return String(error);
}

function detailOf(message: string, secret: string): string {
  return truncate(redactSecrets(message.trim(), [secret]), DETAIL_MAX);
}

function withDetail(prefix: string, detail: string): string {
  if (detail === '')
    return prefix;
  return `${prefix}\n${detail}`;
}

function truncate(value: string, max: number): string {
  return value.length > max
    ? value.slice(0, max)
    : value;
}
