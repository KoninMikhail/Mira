import { isPresent } from '../../shared/lib/guards/index.ts';
import type { CoreLogger } from './types.ts';

export interface RecordedLog {
  level: 'info' | 'warn' | 'error';
  message: string;
  fields: Record<string, unknown>;
}

export function recordingLogger(): CoreLogger & { entries: RecordedLog[] } {
  const entries: RecordedLog[] = [];
  const record =
    (level: RecordedLog['level']) =>
    (message: string, fields?: Record<string, unknown>): void => {
      const stored: Record<string, unknown> = {};
      if (isPresent(fields))
        Object.assign(stored, fields);
      entries.push({ level, message, fields: stored });
    };
  return {
    entries,
    info: record('info'),
    warn: record('warn'),
    error: record('error'),
  };
}
