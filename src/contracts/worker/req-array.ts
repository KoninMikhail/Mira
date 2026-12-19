import { fieldPath } from './field-path.ts';
import { isAbsent } from './is-absent.ts';
import { malformed } from './malformed.ts';

export function reqArray<T>(
  src: Record<string, unknown>,
  key: string,
  path: string,
  item: (value: unknown, itemPath: string) => T,
): T[] {
  const at = fieldPath(path, key);
  if (isAbsent(src, key))
    malformed(at, `${at} must be an array`);
  const value = src[key];
  if (!Array.isArray(value))
    malformed(at, `${at} must be an array`);
  return value.map((entry, index) => item(entry, `${at}[${String(index)}]`));
}
