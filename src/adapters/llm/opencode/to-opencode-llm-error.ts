import { isPresent } from '../../../shared/lib/guards/index.ts';
import { LlmError, type LlmErrorCode } from '../../../worker/ports/llm.ts';
import { redactSecrets } from '../redact.ts';
import { classifyOpenCodeMessage } from './classify-opencode-message.ts';

const DETAIL_MAX = 4000;

function detailOf(raw: string, secrets: readonly string[]): string {
  return redactSecrets(raw, secrets).trim().slice(0, DETAIL_MAX);
}

function compose(prefix: string, detail: string): string {
  if (detail === '')
    return prefix;
  return `${prefix}\n${detail}`;
}

function recordOf(error: unknown): Record<string, unknown> | undefined {
  if (typeof error === 'object' && error !== null)
    return error as Record<string, unknown>;
  return undefined;
}

function textOf(error: unknown): string {
  if (error instanceof Error)
    return error.message;
  return String(error);
}

function statusOf(record: Record<string, unknown> | undefined): number | undefined {
  const cause = record?.['cause'];
  if (typeof cause !== 'object' || cause === null)
    return undefined;
  const status = (cause as Record<string, unknown>)['status'];
  if (typeof status !== 'number')
    return undefined;
  return status;
}

function build(
  code: LlmErrorCode,
  message: string,
  error: unknown,
  status: number | undefined,
): LlmError {
  if (!isPresent(status))
    return new LlmError(code, message, { cause: error });
  return new LlmError(code, message, { cause: error, status });
}

export function toOpenCodeLlmError(
  error: unknown,
  context: { secrets: readonly string[]; aborted: boolean },
): LlmError {
  if (context.aborted)
    return new LlmError('aborted', 'LLM request aborted', { cause: error });
  if (error instanceof LlmError)
    return error;

  const record = recordOf(error);
  const name = record?.['name'];
  const reason = record?.['reason'];
  const tag = record?.['_tag'];
  const detail = detailOf(textOf(error), context.secrets);

  if (name === 'ClientError' && reason === 'Transport')
    return build('network', compose('opencode transport failed', detail), error, undefined);
  if (name === 'ClientError' && reason === 'UnexpectedStatus') {
    const status = statusOf(record);
    const serverError = isPresent(status) && status >= 500;
    const code = serverError
      ? 'network'
      : 'internal';
    const label = isPresent(status)
      ? String(status)
      : 'unknown';
    return build(code, compose(`LLM request failed: status code ${label}`, detail), error, status);
  }
  if (tag === 'SessionNotFoundError')
    return build('internal', compose('opencode session not found', detail), error, undefined);
  if (tag === 'ServiceUnavailableError') {
    const classified = classifyOpenCodeMessage(textOf(error));
    return build(classified.code, compose(classified.prefix, detail), error, undefined);
  }
  if (error instanceof Error)
    return build('internal', detail, error, undefined);
  return build('internal', detailOf(String(error), context.secrets), error, undefined);
}
