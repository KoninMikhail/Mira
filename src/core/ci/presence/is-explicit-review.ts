import type { TriggerKind } from '../../../contracts/worker/index.ts';

/**
 * Explicit human request (`@mira review` / CLI). Skips CI wait and re-runs even
 * when this SHA is already recorded in the state store.
 */
export function isExplicitReview(trigger: TriggerKind): boolean {
  return trigger === 'manual' || trigger === 'chatops';
}
