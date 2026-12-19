/** Copy of src/core/partition/glob.ts (adapters must not import core). */

function escapeRegexLiteral(char: string): string {
  return char.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Compile a glob pattern to a RegExp anchored to the full path. */
export function compileGlobPattern(glob: string): RegExp {
  const normalized = glob.replaceAll('\\', '/');
  let pattern = '^';
  let index = 0;

  while (index < normalized.length) {
    const char = normalized[index];

    if (char === undefined)
      break;

    if (char === '*') {
      if (normalized[index + 1] === '*') {
        if (normalized[index + 2] === '/') {
          pattern += '(?:.*/)?';
          index += 3;
        } else {
          pattern += '.*';
          index += 2;
        }

        continue;
      }

      pattern += '[^/]*';
      index += 1;
      continue;
    }

    if (char === '?') {
      pattern += '[^/]';
      index += 1;
      continue;
    }

    if (char === '/') {
      pattern += '/';
      index += 1;
      continue;
    }

    pattern += escapeRegexLiteral(char);
    index += 1;
  }

  pattern += '$';
  return new RegExp(pattern);
}
