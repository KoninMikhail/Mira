const RESULT_MAX = 32 * 1024;

export function truncateToolResult(text: string): string {
  if (text.length <= RESULT_MAX)
    return text;

  return `${text.slice(0, RESULT_MAX)}\ntruncated`;
}
