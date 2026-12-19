import { isPresent } from '../../shared/lib/guards/index.ts';

export function requireText(value: string | undefined, name: string): string {
  const text = isPresent(value)
    ? value.trim()
    : '';
  if (text.length === 0)
    throw new Error(`${name} is empty`);
  return text;
}
