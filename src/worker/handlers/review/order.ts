/**
 * Deterministic finding order: higher severity, then path (`localeCompare`),
 * then start line.
 *
 * Path order stays locale-aware on purpose. `es-toolkit`'s `orderBy` compares
 * strings by UTF-16 code units, which disagrees with `localeCompare` for case
 * and non-ASCII paths and would change which findings survive the publication cap.
 */
import type { Finding } from '../../../contracts/worker/index.ts';
import { SEVERITY_RANK } from './constants.ts';

function compareFindings(left: Finding, right: Finding): number {
  const severityDelta = SEVERITY_RANK[right.severity] - SEVERITY_RANK[left.severity];

  if (severityDelta !== 0)
    return severityDelta;

  const pathDelta = left.filePath.localeCompare(right.filePath);

  if (pathDelta !== 0)
    return pathDelta;

  const leftLine = left.lineStart ?? 0;
  const rightLine = right.lineStart ?? 0;
  return leftLine - rightLine;
}

/** Order items by the {@link Finding} selected from each one. Does not mutate `items`. */
export function orderByFinding<T>(items: readonly T[], getFinding: (item: T) => Finding): T[] {
  return [...items].sort((left, right) => compareFindings(getFinding(left), getFinding(right)));
}
