import { checkString } from './check-string.ts';
import { fieldPath } from './field-path.ts';
import { isAbsent } from './is-absent.ts';
import type { StringOpts } from './types.ts';

export function optString(
  src: Record<string, unknown>,
  key: string,
  path: string,
  opts?: StringOpts,
): string | undefined {
  if (isAbsent(src, key))
    return undefined;
  return checkString(src[key], fieldPath(path, key), opts);
}
