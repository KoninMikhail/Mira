/**
 * Copy and helpers for the MR comment posted when the review engine could not
 * run at all (auth, dead model slug, network, or empty agent output). Keep this
 * out of the GitLab adapter so LogPublisher gets the same summary.
 *
 * The lines themselves live in `locales/<lng>/unavailable.json` and arrive
 * through the {@link Translator} port.
 */
import type { ReviewResult } from '../contracts/worker/index.ts';
import type { ReviewLocale } from './policy/index.ts';
import type { Translator } from './ports/index.ts';

/** Sentinel degradation; publisher uses it to skip the "OK / 0 findings" heading. */
export const UNAVAILABLE_REVIEW_NOTE = 'engine-unavailable';

/** Why every review unit failed — drives MR copy so we do not blame keys by default. */
export type UnavailableKind = 'auth' | 'model' | 'network' | 'output';

const DETAIL_MAX = 400;

export function pickUnavailableReviewSummary(
  translator: Translator,
  kind: UnavailableKind = 'output',
  random: () => number = Math.random,
  detail?: string,
  locale: ReviewLocale = 'ru',
): string {
  const pool = translator.list(locale, 'unavailable', kind);
  const index = Math.min(pool.length - 1, Math.max(0, Math.floor(random() * pool.length)));
  const body = pool[index] ?? pool[0];
  const parts = [body];
  const trimmed = detail?.trim();

  if (trimmed !== undefined && trimmed !== '')
    parts.push(
      translator.text(locale, 'unavailable', 'technical', {
        detail: truncate(trimmed, DETAIL_MAX),
      }),
    );

  parts.push(translator.text(locale, 'unavailable', `footer.${kind}`));
  return parts.join('\n\n');
}

function truncate(value: string, max: number): string {
  return value.length > max
    ? `${value.slice(0, max)}…`
    : value;
}

export function isUnavailableReview(result: ReviewResult): boolean {
  return result.degradations?.includes(UNAVAILABLE_REVIEW_NOTE) === true;
}

export function unavailableReviewResult(summary: string): ReviewResult {
  return {
    verdict: 'ok',
    summary,
    findings: [],
    degradations: [UNAVAILABLE_REVIEW_NOTE],
  };
}
