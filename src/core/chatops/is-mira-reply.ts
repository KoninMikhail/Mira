import { REPLY_MARKER } from './markers.ts';

/** True when this note body is a Mira conversational reply. */
export function isMiraReply(body: string): boolean {
  return body.trimStart().startsWith(REPLY_MARKER);
}
