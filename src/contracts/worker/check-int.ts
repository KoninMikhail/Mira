import { isPresent } from '../../shared/lib/guards/index.ts';
import { malformed } from './malformed.ts';
import type { IntOpts } from './types.ts';

export function checkInt(value: unknown, path: string, opts: IntOpts): number {
  if (typeof value !== 'number' || !Number.isInteger(value))
    malformed(path, `${path} must be an integer`);
  if (value < opts.min)
    malformed(path, `${path} must be an integer >= ${String(opts.min)}`);
  const max = opts.max;
  if (isPresent(max) && value > max)
    malformed(path, `${path} must be an integer <= ${String(max)}`);
  return value;
}
