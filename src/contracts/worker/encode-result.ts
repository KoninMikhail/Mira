import { MAX_RESULT_BYTES } from './constants.ts';
import { encode } from './encode-message.ts';
import type { WorkerResult } from './types.ts';
import { validateResult } from './validate-result.ts';

export function encodeResult(result: WorkerResult): Buffer {
  return encode(validateResult(result), MAX_RESULT_BYTES);
}
