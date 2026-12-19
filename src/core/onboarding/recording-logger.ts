import type { CoreLogger } from '../dispatch/index.ts';

type LogLine = [string, string, Record<string, unknown> | undefined];

export function recordingLogger(): { logger: CoreLogger; lines: LogLine[] } {
  const lines: LogLine[] = [];
  const record =
    (level: string) =>
    (message: string, fields?: Record<string, unknown>): void => {
      lines.push([level, message, fields]);
    };
  return {
    lines,
    logger: { info: record('info'), warn: record('warn'), error: record('error') },
  };
}
