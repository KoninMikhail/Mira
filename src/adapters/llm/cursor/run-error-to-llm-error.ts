import { RUN_LIMIT_REACHED_CODE, type RunError } from '@cursor/sdk';

import { isPresent } from '../../../shared/lib/guards/index.ts';
import { LlmError, type LlmErrorCode } from '../../../worker/ports/llm.ts';
import { redactSecrets } from '../redact.ts';
import { ERROR_DETAIL_MAX } from './error-detail-max.ts';
import { omitAbsentStatus } from './omit-absent-status.ts';
import { truncate } from './truncate.ts';
import { withDetail } from './with-detail.ts';

export function runErrorToLlmError(error: RunError | undefined, secret: string): LlmError {
  const detail = truncate(redactSecrets((error?.message ?? '').trim(), [secret]), ERROR_DETAIL_MAX);
  const code = error?.code;
  if (code === 'structured_output_not_json' || code === 'structured_output_schema_mismatch')
    return plain('output', withDetail(`LLM output does not match the schema: ${code}`, detail));
  if (code === RUN_LIMIT_REACHED_CODE)
    return plain('truncated', withDetail('LLM run limit reached', detail));
  const prefix = isPresent(code) && code !== ''
    ? `LLM run failed (${code})`
    : 'LLM run failed';
  return plain('internal', withDetail(prefix, detail));
}

function plain(code: LlmErrorCode, message: string): LlmError {
  return omitAbsentStatus(new LlmError(code, message), undefined);
}
