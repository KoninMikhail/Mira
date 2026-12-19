import type { ReviewResult } from '../../../contracts/worker/index.ts';
import { stripWrappingFence } from '../../shared/index.ts';
import { validateFindings } from './validate-findings.ts';

export function parseReviewText(text: string): ReviewResult {
  const parsed: unknown = JSON.parse(stripWrappingFence(text));
  return validateFindings(parsed);
}
