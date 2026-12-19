import type { FileDiffSection } from './types.ts';

/**
 * Split a unified diff into whole-file sections keyed by the post-image (`b/`) path.
 * Sections never cross `diff --git` markers.
 */
export function parseDiffSections(diff: string): FileDiffSection[] {
  const trimmed = diff.trim();

  if (trimmed.length === 0)
    return [];

  const sections: FileDiffSection[] = [];
  const lines = diff.split('\n');
  let currentPath: string | undefined;
  let currentLines: string[] = [];

  const flush = (): void => {
    if (currentPath === undefined)
      return;

    sections.push({
      path: currentPath,
      content: currentLines.join('\n'),
    });
    currentPath = undefined;
    currentLines = [];
  };

  for (const line of lines) {
    const marker = line.match(/^diff --git a\/(.+?) b\/(.+)$/);

    if (marker) {
      flush();
      currentPath = marker[2];
      currentLines = [line];
      continue;
    }

    if (currentPath !== undefined)
      currentLines.push(line);
  }

  flush();
  return sections;
}
