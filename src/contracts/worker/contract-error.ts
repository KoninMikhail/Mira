export type ContractErrorCode =
  | 'malformed'
  | 'unversioned'
  | 'unsupported-version'
  | 'unknown-kind'
  | 'too-large';

/** Failure of worker wire encode or decode. */
export class ContractError extends Error {
  readonly code: ContractErrorCode;
  readonly path: string;

  constructor(code: ContractErrorCode, message: string, path?: string) {
    super(message);
    this.name = 'ContractError';
    this.code = code;
    this.path = path ?? '';
  }
}
