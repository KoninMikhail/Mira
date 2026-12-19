import { isAbsent } from './is-absent.ts';
import { reqEnum } from './req-enum.ts';

export function optEnum<T extends string>(
  src: Record<string, unknown>,
  key: string,
  path: string,
  values: readonly T[],
): T | undefined {
  if (isAbsent(src, key))
    return undefined;
  return reqEnum(src, key, path, values);
}
