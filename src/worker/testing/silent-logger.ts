import type { LogFields, WorkerLogger } from '../ports/index.ts';

type SilentEntry = { level: string; message: string; fields?: LogFields };

function discard(_message: string, _fields?: LogFields): void {}

export const silentLogger: WorkerLogger & { readonly entries: SilentEntry[] } = {
  entries: [],
  debug: discard,
  info: discard,
  warn: discard,
  error: discard,
};
