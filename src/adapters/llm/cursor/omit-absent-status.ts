import { isPresent } from '../../../shared/lib/guards/index.ts';
import type { LlmError } from '../../../worker/ports/llm.ts';

/**
 * `LlmError` declares `status` as a class field, so the key exists even when
 * the constructor does not assign it. Callers treat a missing key as "no status".
 */
export function omitAbsentStatus(error: LlmError, status: number | undefined): LlmError {
  if (!isPresent(status))
    Reflect.deleteProperty(error, 'status');
  return error;
}
