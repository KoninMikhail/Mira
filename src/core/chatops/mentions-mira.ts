import { MIRA_MENTION } from './constants.ts';

/** True when the note body tags Mira (command or free-text). */
export function mentionsMira(noteBody: string): boolean {
  return MIRA_MENTION.test(noteBody);
}
