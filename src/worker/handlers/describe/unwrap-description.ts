/** Drop a wrapping markdown fence so the PATCH body is the description itself. */
export function unwrapDescription(text: string): string {
  const trimmed = text.trim();
  const match = /^```(?:\w+)?\s*\n?([\s\S]*?)\n?```$/.exec(trimmed);
  return (match?.[1] ?? trimmed).trim();
}
