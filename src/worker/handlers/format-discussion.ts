import { formatThread } from '../shared/index.ts';
import { matchesAny, parseDiffSections } from './review/index.ts';
import type { AssistantPromptInput } from './types.ts';

/** The original location may be stale. Only quote lines present in the current diff. */
function excerpt(diff: string, path: string, line: number): string | undefined {
  const file = parseDiffSections(diff).find((section) => section.path === path);
  if (!file)
    return undefined;

  for (const hunk of file.content.split(/^@@ /m).slice(1)) {
    const header = /^-\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(hunk);
    if (!header)
      continue;
    const offset = line - Number(header[1]);
    if (offset < 0 || offset >= Number(header[2] ?? 1))
      continue;

    const current = hunk
      .split('\n')
      .slice(1)
      .filter((row) => /^[ +]/.test(row));
    if (!current[offset])
      return undefined;
    const start = Math.max(0, offset - 4);
    return current
      .slice(start, offset + 5)
      .map((row, index) => `    ${String(line - offset + start + index)} | ${row.slice(0, 300)}`)
      .join('\n');
  }
  return undefined;
}

export function formatDiscussion(
  input: AssistantPromptInput,
  diff: string,
  ignoredGlobs: readonly string[],
): string {
  const first = input.thread[0];
  if (input.chatKind !== 'thread' || !first)
    return formatThread(input.thread);

  const parts = ['### Original discussion', formatThread([first])];
  // A finding published without an inline position still carries its location in the heading.
  const anchor =
    /\n\nOriginal discussion location: ([^\n]+)$/.exec(input.userMessage)?.[1]
    ?? (first.role === 'mira'
      ? / · `([^`\n]+)`$/m.exec(first.body)?.[1]
      : undefined);
  const location = /^(.+):(\d+)$/.exec(anchor ?? '');
  const path = location?.[1];
  if (path && !matchesAny(path, [...ignoredGlobs])) {
    const code = excerpt(diff, path, Number(location[2]));
    if (code)
      parts.push(`### Current diff near ${anchor}`, code);
  }
  if (input.thread.length > 1)
    parts.push('### Follow-up messages', formatThread(input.thread.slice(1)));
  return parts.join('\n\n');
}
