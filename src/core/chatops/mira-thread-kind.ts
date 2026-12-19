import { FINDING_MARKER_RE, SUMMARY_MARKER } from './constants.ts';

/**
 * Classify a discussion from its first note: Mira finding thread, Mira
 * summary thread, or neither.
 */
export function miraThreadKind(firstNoteBody: string): 'finding' | 'summary' | undefined {
  if (FINDING_MARKER_RE.test(firstNoteBody))
    return 'finding';

  if (firstNoteBody.includes(SUMMARY_MARKER))
    return 'summary';

  return undefined;
}
