import { isPresent } from '../../shared/lib/guards/index.ts';
import { malformed } from './malformed.ts';
import type { StringOpts } from './types.ts';

export function checkString(value: unknown, path: string, opts?: StringOpts): string {
  if (typeof value !== 'string')
    malformed(path, `${path} must be a string`);
  if (opts?.nonEmpty === true && value.length === 0)
    malformed(path, `${path} must be a non-empty string`);
  const max = opts?.max;
  const overMax = isPresent(max) && value.length > max;
  if (overMax)
    malformed(path, `${path} must be at most ${String(max)} characters`);
  const pattern = opts?.pattern;
  const mismatches = isPresent(pattern) && !pattern.test(value);
  if (mismatches)
    malformed(path, `${path} must match ${pattern.source}`);
  return value;
}
