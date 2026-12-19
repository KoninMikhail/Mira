import type { PresenceAckKind } from './types.ts';

/** Hidden per-SHA+kind marker so wait retries do not rotate the joke. */
export function ackMarker(sha: string, kind: PresenceAckKind): string {
  return `<!-- mira:ack:${sha}:${kind} -->`;
}
