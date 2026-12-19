import type { Finding } from '../../../contracts/worker/index.ts';
import type { ReviewLocale } from '../../../core/policy/index.ts';
import type { Translator } from '../../../core/ports/index.ts';
import { I18nTranslator } from '../../i18n/index.ts';
import { countBySeverity } from '../count-by-severity.ts';

/** Human tally for the summary; empty buckets are omitted. */
export function formatSeverityTally(
  findings: readonly Finding[],
  locale: ReviewLocale = 'ru',
  translator: Translator = new I18nTranslator(),
): string {
  const counts = countBySeverity(findings);
  const parts: string[] = [];

  if (counts.critical > 0)
    parts.push(translator.text(locale, 'publisher', 'tally.critical', { count: counts.critical }));

  if (counts.major > 0)
    parts.push(translator.text(locale, 'publisher', 'tally.major', { count: counts.major }));

  if (counts.minor > 0)
    parts.push(translator.text(locale, 'publisher', 'tally.minor', { count: counts.minor }));

  return parts.join(', ');
}
