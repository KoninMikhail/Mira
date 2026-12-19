export function pickOne(items: readonly string[], random: () => number = Math.random): string {
  const count = items.length;
  const index = Math.min(count - 1, Math.max(0, Math.floor(random() * count)));
  return items[index] ?? items[0] ?? '';
}
