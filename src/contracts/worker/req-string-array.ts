import { malformed } from './malformed.ts';
import { reqArray } from './req-array.ts';

export function reqStringArray(src: Record<string, unknown>, key: string, path: string): string[] {
  return reqArray(src, key, path, (value, itemPath) => {
    if (typeof value !== 'string')
      malformed(itemPath, `${itemPath} must be a string`);
    return value;
  });
}
