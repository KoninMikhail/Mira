import { fieldPath } from './field-path.ts';
import { isAbsent } from './is-absent.ts';
import { malformed } from './malformed.ts';

export function reqBool(src: Record<string, unknown>, key: string, path: string): boolean {
  const at = fieldPath(path, key);
  if (isAbsent(src, key))
    malformed(at, `${at} must be a boolean`);
  const value = src[key];
  if (typeof value !== 'boolean')
    malformed(at, `${at} must be a boolean`);
  return value;
}
