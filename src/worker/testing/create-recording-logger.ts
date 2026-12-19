import { isPresent } from '../../shared/lib/guards/index.ts';
import type { LogFields, WorkerLogger } from '../ports/index.ts';

type RecordingEntry = {
  level: 'debug' | 'info' | 'warn' | 'error';
  message: string;
  fields?: LogFields;
};

export function createRecordingLogger(): WorkerLogger & { readonly entries: RecordingEntry[] } {
  const entries: RecordingEntry[] = [];
  const write =
    (level: RecordingEntry['level']) =>
    (message: string, fields?: LogFields): void => {
      const entry: RecordingEntry = { level, message };
      if (isPresent(fields))
        entry.fields = fields;
      entries.push(entry);
    };
  return {
    entries,
    debug: write('debug'),
    info: write('info'),
    warn: write('warn'),
    error: write('error'),
  };
}
