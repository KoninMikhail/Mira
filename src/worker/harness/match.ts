/** Model id patterns: `*` matches any run of characters; everything else is literal. */
import { escapeRegExp } from 'es-toolkit';

export function matchesModel(pattern: string, model: string): boolean {
  const source = pattern.split('*').map(escapeRegExp).join('.*');
  return new RegExp(`^${source}$`, 'u').test(model);
}
