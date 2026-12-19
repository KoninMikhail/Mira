import { isPresent } from '../../shared/lib/guards/index.ts';

export function isAbsent(src: Record<string, unknown>, key: string): boolean {
  return !Object.hasOwn(src, key) || !isPresent(src[key]);
}
