import { malformed } from './malformed.ts';

export function asRecord(value: unknown, path: string): Record<string, unknown> {
  const plain = typeof value === 'object' && value !== null && !Array.isArray(value);
  if (!plain) {
    const label = path === ''
      ? 'value'
      : path;
    malformed(path, `${label} must be an object`);
  }
  return value as Record<string, unknown>;
}
