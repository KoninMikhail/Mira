import { fieldPath } from './field-path.ts';
import { isAbsent } from './is-absent.ts';
import { malformed } from './malformed.ts';

export function reqEnum<T extends string>(
  src: Record<string, unknown>,
  key: string,
  path: string,
  values: readonly T[],
): T {
  const at = fieldPath(path, key);
  if (isAbsent(src, key))
    malformed(at, `${at} must be one of: ${values.join(', ')}`);
  const value = src[key];
  const allowed = typeof value === 'string' && (values as readonly string[]).includes(value);
  if (!allowed)
    malformed(at, `${at} must be one of: ${values.join(', ')}`);
  return value as T;
}
