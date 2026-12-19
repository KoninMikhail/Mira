import { MAX_RESULT_BYTES } from './constants.ts';
import { parse } from './parse-message.ts';
import type { WorkerResult } from './types.ts';
import { validateResult } from './validate-result.ts';

export function decodeResult(bytes: Buffer | string): WorkerResult {
  return validateResult(parse(bytes, MAX_RESULT_BYTES));
}
