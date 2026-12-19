import { ContractError } from './contract-error.ts';
import { textOf } from './text-of.ts';

function byteLength(bytes: Buffer | string): number {
  return Buffer.isBuffer(bytes)
    ? bytes.length
    : Buffer.byteLength(bytes, 'utf8');
}

export function parse(bytes: Buffer | string, max: number): unknown {
  if (byteLength(bytes) > max)
    throw new ContractError('too-large', 'message exceeds the size limit', '');
  try {
    return JSON.parse(textOf(bytes));
  } catch {
    throw new ContractError('malformed', 'message is not valid JSON', '');
  }
}
