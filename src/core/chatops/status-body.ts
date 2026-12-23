import { REPLY_MARKER } from './markers.ts';
import { STATUS_MARKER } from './status-marker.ts';

/** Status note body: hidden marker plus visible copy. */
export function statusBody(text: string): string {
  return `${STATUS_MARKER}\n\n${text}`;
}

/** Final conversational body that replaces a status note. */
export function replyBody(text: string): string {
  return `${REPLY_MARKER}\n\n${text}`;
}
