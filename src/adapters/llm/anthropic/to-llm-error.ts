/**
 * Maps Anthropic SDK failures onto `LlmError`. Every message is redacted with the
 * key from the request that failed and capped at 4000 characters of detail.
 */
import Anthropic from '@anthropic-ai/sdk';

import { LlmError, type LlmErrorCode } from '../../../worker/ports/llm.ts';
import { redactSecrets } from '../redact.ts';
import { KeyReadError } from './key-read-error.ts';

/** Copied verbatim from the OpenAI adapter error mapping. */
const MODEL_ERROR =
  /cannot use this model|rejected model|unknown model|model .* not (available|found)/i;

const DETAIL_MAX = 4000;

export function toLlmError(
  error: unknown,
  context: { secret: string; aborted: boolean },
): LlmError {
  if (context.aborted)
    return llmError('aborted', 'LLM request aborted', error);
  if (error instanceof Anthropic.APIUserAbortError)
    return llmError('aborted', 'LLM request aborted', error);
  if (error instanceof Anthropic.APIConnectionTimeoutError)
    return llmError('timeout', 'LLM request timed out', error);
  if (error instanceof Anthropic.APIConnectionError)
    return llmError(
      'network',
      `LLM connection failed: ${detail(error.message, context.secret)}`,
      error,
    );
  if (error instanceof Anthropic.APIError && typeof error.status === 'number')
    return fromStatus(error.status, error, context.secret);
  if (error instanceof Anthropic.AnthropicError && error.cause instanceof KeyReadError)
    return llmError(
      'auth',
      `LLM api key unavailable: ${detail(error.cause.message, context.secret)}`,
      error,
    );
  const text = error instanceof Error
    ? error.message
    : String(error);
  return llmError('internal', detail(text, context.secret), error);
}

function fromStatus(status: number, error: Anthropic.APIError, secret: string): LlmError {
  const code = codeForStatus(status, error.message);
  const prefix =
    status === 401 || status === 403
      ? `LLM rejected api key: status code ${String(status)}`
      : `LLM request failed: status code ${String(status)}`;
  return llmError(code, withDetail(prefix, detail(error.message, secret)), error, status);
}

/**
 * `LlmError` declares `status` as a class field, so the key exists even when
 * the constructor does not assign it. Callers treat a missing key as "no status".
 */
function llmError(code: LlmErrorCode, message: string, cause: unknown, status?: number): LlmError {
  const mapped =
    status !== undefined
      ? new LlmError(code, message, { status, cause })
      : new LlmError(code, message, { cause });
  if (status === undefined)
    Reflect.deleteProperty(mapped, 'status');
  return mapped;
}

function codeForStatus(status: number, message: string): LlmErrorCode {
  if (status === 401 || status === 403 || status === 402)
    return 'auth';
  if (status === 404)
    return 'model';
  if (status === 408)
    return 'timeout';
  if (status === 429)
    return 'rate-limit';
  if (status >= 500)
    return 'network';
  if (status >= 400 && status < 500 && MODEL_ERROR.test(message))
    return 'model';
  if (status >= 400 && status < 500)
    return 'output';
  return 'internal';
}

function detail(message: string, secret: string): string {
  return truncate(redactSecrets(message.trim(), [secret]), DETAIL_MAX);
}

function withDetail(prefix: string, value: string): string {
  if (value === '')
    return prefix;
  return `${prefix}\n${value}`;
}

function truncate(value: string, max: number): string {
  return value.length > max
    ? value.slice(0, max)
    : value;
}
