import { miraRequest } from './mira-request.ts';

/** True when the note body tags Mira (command or free-text). */
export function mentionsMira(noteBody: string): boolean {
  return miraRequest(noteBody) !== undefined;
}
