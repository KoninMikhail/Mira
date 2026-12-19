import { compileGlobPattern } from './compile-glob-pattern.ts';

/** Return true when `path` matches at least one glob in `globs`. */
export function matchesAny(path: string, globs: string[]): boolean {
  if (globs.length === 0)
    return false;

  const normalizedPath = path.replaceAll('\\', '/');
  for (const glob of globs) if (compileGlobPattern(glob).test(normalizedPath))
    return true;

  return false;
}
