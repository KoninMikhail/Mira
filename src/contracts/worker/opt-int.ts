import { checkInt } from './check-int.ts';
import { fieldPath } from './field-path.ts';
import { isAbsent } from './is-absent.ts';
import type { IntOpts } from './types.ts';

export function optInt(
  src: Record<string, unknown>,
  key: string,
  path: string,
  opts: IntOpts,
): number | undefined {
  if (isAbsent(src, key))
    return undefined;
  return checkInt(src[key], fieldPath(path, key), opts);
}
