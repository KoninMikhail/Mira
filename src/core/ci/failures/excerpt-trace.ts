import { CI_TRACE_MAX_CHARS } from '../constants.ts';

/** Keep the tail of the log; prefer a line boundary when slicing. */
export function excerptTrace(trace: string, maxChars = CI_TRACE_MAX_CHARS): string {
  const normalized = trace.replaceAll('\r\n', '\n').trimEnd();

  if (normalized.length <= maxChars)
    return normalized;

  const tail = normalized.slice(-maxChars);
  const firstNewline = tail.indexOf('\n');
  const sliced =
    firstNewline >= 0 && firstNewline + 1 < tail.length
      ? tail.slice(firstNewline + 1)
      : tail;
  return `…\n${sliced}`;
}
