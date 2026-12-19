import type { ContextBudgetEstimate } from '../../ports/index.ts';

/** Estimate diff payload size for budgeting (bytes or rough tokens). */
export function estimateContentSize(content: string, estimate: ContextBudgetEstimate): number {
  const byteLength = Buffer.byteLength(content, 'utf8');

  if (estimate === 'bytes')
    return byteLength;

  return Math.ceil(byteLength / 4);
}
