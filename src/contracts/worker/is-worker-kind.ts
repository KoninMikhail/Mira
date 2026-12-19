import type { WorkerKind } from './types.ts';
import { WORKER_KINDS } from './worker-kinds.ts';

export function isWorkerKind(value: unknown): value is WorkerKind {
  return typeof value === 'string' && (WORKER_KINDS as readonly string[]).includes(value);
}
