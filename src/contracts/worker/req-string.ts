import { checkString } from './check-string.ts';
import { fieldPath } from './field-path.ts';
import { isAbsent } from './is-absent.ts';
import { malformed } from './malformed.ts';
import type { StringOpts } from './types.ts';

export function reqString(
  src: Record<string, unknown>,
  key: string,
  path: string,
  opts?: StringOpts,
): string {
  const at = fieldPath(path, key);
  if (isAbsent(src, key))
    malformed(at, `${at} must be a string`);
  return checkString(src[key], at, opts);
}
