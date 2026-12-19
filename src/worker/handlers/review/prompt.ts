/**
 * Review prompt rendering. CI text lives in `src/worker/shared/ci-text.ts`.
 * Shared MR placeholders live in `src/worker/shared/render-template.ts`.
 */
import { ciFailuresText, ciStatusText, mrValues, renderTemplate } from '../../shared/index.ts';
import type { ReviewUnitContext } from './types.ts';

export function renderReviewPrompt(
  template: string,
  unit: ReviewUnitContext,
  ignoredGlobs: readonly string[],
): string {
  return renderTemplate(template, {
    ...mrValues(unit, ignoredGlobs),
    'ci.status': ciStatusText(unit.ci),
    'ci.failures': ciFailuresText(unit.ci),
  });
}
