export function withDetail(prefix: string, detail: string): string {
  if (detail === '')
    return prefix;
  return `${prefix}\n${detail}`;
}
