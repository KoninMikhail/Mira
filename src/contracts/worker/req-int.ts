import { checkInt } from './check-int.ts';
import { fieldPath } from './field-path.ts';
import { isAbsent } from './is-absent.ts';
import { malformed } from './malformed.ts';
import type { IntOpts } from './types.ts';

export function reqInt(
  src: Record<string, unknown>,
  key: string,
  path: string,
  opts: IntOpts,
): number {
  const at = fieldPath(path, key);
  if (isAbsent(src, key))
    malformed(at, `${at} must be an integer`);
  return checkInt(src[key], at, opts);
}
