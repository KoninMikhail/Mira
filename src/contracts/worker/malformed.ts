import { ContractError } from './contract-error.ts';

export function malformed(path: string, message: string): never {
  throw new ContractError('malformed', message, path);
}
