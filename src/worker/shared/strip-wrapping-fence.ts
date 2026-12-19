/** Remove one wrapping markdown fence. The original text is kept when there is none. */
export function stripWrappingFence(text: string): string {
  const match = /^```(?:\w+)?\s*\n?([\s\S]*?)\n?```$/.exec(text.trim());
  return (match?.[1] ?? text).trim();
}
