/** Failure of route configuration, resolution, or envelope decoding. */
export class RouteContractError extends Error {
  readonly code:
    | 'duplicate-route'
    | 'missing-default'
    | 'unknown-route'
    | 'model-not-allowed'
    | 'invalid-catalog'
    | 'unversioned'
    | 'malformed'
    | 'unsupported-version'
    | 'missing-source-event';

  constructor(code: RouteContractError['code'], message: string) {
    super(message);
    this.name = 'RouteContractError';
    this.code = code;
  }
}
