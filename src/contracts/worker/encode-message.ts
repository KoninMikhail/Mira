import { ContractError } from './contract-error.ts';

export function encode(value: unknown, max: number): Buffer {
  const bytes = Buffer.from(JSON.stringify(value), 'utf8');
  if (bytes.length > max)
    throw new ContractError('too-large', 'message exceeds the size limit', '');
  return bytes;
}
