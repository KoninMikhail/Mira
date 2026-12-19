/**
 * Copy and helpers for the pre-review MR presence comment (CI wait / start).
 * Keep this out of the GitLab adapter so LogPublisher gets the same summary.
 */
import type { ReviewLocale } from '../policy/index.ts';
import type { Translator } from '../ports/index.ts';
import { pickOne } from './pick-one.ts';
import type { PresenceAckKind } from './types.ts';

export function composePresenceSummary(
  translator: Translator,
  kind: PresenceAckKind,
  random: () => number = Math.random,
  locale: ReviewLocale = 'ru',
): string {
  const parts = [pickOne(translator.list(locale, 'presence', kind), random)];

  if (kind === 'wait')
    parts.push(translator.text(locale, 'presence', 'waitFooter'));

  return parts.join('\n\n');
}
