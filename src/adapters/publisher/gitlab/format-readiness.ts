import type { Readiness } from '../../../core/ci/index.ts';
import type { ReviewLocale } from '../../../core/policy/index.ts';
import type { Translator } from '../../../core/ports/index.ts';

export function formatReadiness(
  status: Readiness,
  locale: ReviewLocale,
  translator: Translator,
): string {
  const { passed, total, warnings } = status;
  const text = (key: string) =>
    translator.text(locale, 'publisher', `readiness.${key}`, { passed, total, warnings });
  const lines = [`**CI:** ${text(`ci.${status.ci}`)}.`];
  if (total > 0)
    lines.push(text('progress'));
  if (warnings > 0)
    lines.push(text('warnings'));
  return `${lines.join(' ')}\n\n**MR:** ${text(`merge.${status.merge}`)}`;
}
