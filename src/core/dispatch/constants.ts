import type { WorkerKind } from '../../contracts/worker/index.ts';

/** Default cap on findings per review. */
export const DEFAULT_MAX_FINDINGS = 50;

export const DEFAULT_DEADLINE_MS: Readonly<Record<WorkerKind, number>> = {
  review: 900_000,
  describe: 300_000,
  reply: 300_000,
};
