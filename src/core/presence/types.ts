import type { PresenceKind } from '../ci/index.ts';

/** CI wait/start kinds plus the explicit re-review ack. */
export type PresenceAckKind = PresenceKind | 'rereview';
