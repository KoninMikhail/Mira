// Compare only literal artifacts, not prose. Never append dropped material to
// model output: it may have been omitted because it contained sensitive data.
function artifacts(text: string): Set<string> {
  const found = new Set<string>();
  for (const row of text.split('\n')) {
    const line = row.trim();
    if (/^(?:[-*+]|\d+[.)])\s+\[[ xX~]\]\s/.test(line))
      found.add(line);
    if (/\b(?:closes?|fix(?:es)?|resolves?)\s/i.test(line) && /#\d+|\/issues\/\d+/.test(line))
      found.add(line);
    if (/^\[[^\]]+\]:\s*\S/.test(line))
      found.add(line);
    for (const [ref] of line.matchAll(/(?<![\w./-])[\w./-]*[#!]\d+\b|\b[A-Z][A-Z0-9]+-\d+\b/g))
      found.add(ref);
    for (const [link] of line.matchAll(/!?\[[^[\]]*\](?:\([^)]*\)|\[[^[\]]*\])/g)) found.add(link);
    for (const [url] of line.matchAll(/(?:https?:\/\/|\/uploads\/)[^\s<>"')]+/gi))
      found.add(url.replace(/[.,;:!?]$/, ''));
  }
  return found;
}

export function preservesDescriptionContext(original: string, proposed: string): boolean {
  const required = artifacts(original);
  if (required.size === 0)
    return true;
  const retained = artifacts(proposed);
  return [...required].every((item) => retained.has(item));
}
