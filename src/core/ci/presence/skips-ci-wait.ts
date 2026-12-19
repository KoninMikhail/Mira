import type { TriggerKind } from '../../../contracts/worker/index.ts';
import { isExplicitReview } from './is-explicit-review.ts';

/** Manual ChatOps/CLI must not sit on CI. */
export function skipsCiWait(trigger: TriggerKind): boolean {
  return isExplicitReview(trigger);
}
