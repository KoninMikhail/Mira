import { STATUS_MARKER } from './status-marker.ts';

/** True when this note body is a Mira ChatOps status comment. */
export function isMiraStatus(body: string): boolean {
  return body.trimStart().startsWith(STATUS_MARKER);
}
