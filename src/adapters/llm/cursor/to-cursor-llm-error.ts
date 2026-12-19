import {
  AuthenticationError,
  ConfigurationError,
  CursorSdkError,
  NetworkError,
  RateLimitError,
  RunLimitReachedError,
} from '@cursor/sdk';

import { isPresent } from '../../../shared/lib/guards/index.ts';
import { LlmError, type LlmErrorCode } from '../../../worker/ports/llm.ts';
import { redactSecrets } from '../redact.ts';
import type { CursorStopReason } from './cursor-stop-reason.ts';
import { ERROR_DETAIL_MAX } from './error-detail-max.ts';
import { omitAbsentStatus } from './omit-absent-status.ts';
import { truncate } from './truncate.ts';
import { withDetail } from './with-detail.ts';

export function toCursorLlmError(
  error: unknown,
  context: { secret: string; stopReason: CursorStopReason | undefined },
): LlmError {
  if (context.stopReason === 'aborted')
    return stopped('aborted', 'LLM request aborted', error);
  if (context.stopReason === 'timeout')
    return stopped('timeout', 'LLM request timed out', error);

  const detail = detailOf(error, context.secret);
  const status = statusOf(error);
  if (error instanceof AuthenticationError)
    return build(
      'auth',
      withDetail(`LLM rejected api key${statusPart(status)}`, detail),
      error,
      status,
    );
  if (error instanceof RateLimitError)
    return build(
      'rate-limit',
      withDetail(`LLM request failed${statusPart(status)}`, detail),
      error,
      status,
    );
  if (error instanceof RunLimitReachedError)
    return build('truncated', withDetail('LLM run limit reached', detail), error, status);
  if (error instanceof ConfigurationError && /model/i.test(error.message))
    return build(
      'model',
      withDetail(`LLM model rejected${statusPart(status)}`, detail),
      error,
      status,
    );
  if (error instanceof ConfigurationError)
    return build(
      'internal',
      withDetail(`LLM request rejected${statusPart(status)}`, detail),
      error,
      status,
    );
  if (error instanceof NetworkError)
    return build(
      'network',
      withDetail(`LLM request failed${statusPart(status)}`, detail),
      error,
      status,
    );
  if (error instanceof CursorSdkError)
    return build(
      'internal',
      withDetail(`LLM request failed${statusPart(status)}`, detail),
      error,
      status,
    );
  const message = detail === ''
    ? 'unknown error'
    : detail;
  return build('internal', message, error, undefined);
}

function stopped(code: 'aborted' | 'timeout', message: string, error: unknown): LlmError {
  return build(code, message, error, undefined);
}

function build(
  code: LlmErrorCode,
  message: string,
  error: unknown,
  status: number | undefined,
): LlmError {
  const mapped = isPresent(status)
    ? new LlmError(code, message, { cause: error, status })
    : new LlmError(code, message, { cause: error });
  return omitAbsentStatus(mapped, status);
}

function detailOf(value: unknown, secret: string): string {
  const text = value instanceof Error
    ? value.message
    : String(value ?? '');
  return truncate(redactSecrets(text.trim(), [secret]), ERROR_DETAIL_MAX);
}

function statusOf(error: unknown): number | undefined {
  if (error instanceof CursorSdkError && typeof error.status === 'number')
    return error.status;
  return undefined;
}

function statusPart(status: number | undefined): string {
  if (!isPresent(status))
    return '';
  return `: status code ${String(status)}`;
}
