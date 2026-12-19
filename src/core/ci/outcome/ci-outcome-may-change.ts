import type { PresenceKind } from '../types.ts';

/** Same SHA may still change CI without a new commit — callers must not pin it. */
export function ciOutcomeMayChange(kind: PresenceKind | undefined): boolean {
  return kind === 'red' || kind === 'timeout';
}
