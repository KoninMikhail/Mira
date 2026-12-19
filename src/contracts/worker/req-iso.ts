import { fieldPath } from './field-path.ts';
import { malformed } from './malformed.ts';
import { reqString } from './req-string.ts';

export function reqIso(src: Record<string, unknown>, key: string, path: string): string {
  const at = fieldPath(path, key);
  const value = reqString(src, key, path);
  const utc = value.endsWith('Z') && !Number.isNaN(Date.parse(value));
  if (!utc)
    malformed(at, `${at} must be an ISO-8601 UTC timestamp`);
  return value;
}
