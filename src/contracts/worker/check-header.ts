import { WORKER_SCHEMA_VERSION } from './constants.ts';
import { ContractError } from './contract-error.ts';
import { isWorkerKind } from './is-worker-kind.ts';
import type { WorkerKind } from './types.ts';

export function checkHeader(record: Record<string, unknown>): WorkerKind {
  if (!Object.hasOwn(record, 'schemaVersion'))
    throw new ContractError('unversioned', 'schemaVersion is missing', 'schemaVersion');
  const schemaVersion = record['schemaVersion'];
  if (schemaVersion !== WORKER_SCHEMA_VERSION)
    throw new ContractError(
      'unsupported-version',
      `unsupported schema version ${String(schemaVersion)}`,
      'schemaVersion',
    );
  const kind = record['kind'];
  if (!isWorkerKind(kind))
    throw new ContractError('unknown-kind', `unknown kind ${String(kind)}`, 'kind');
  return kind;
}
