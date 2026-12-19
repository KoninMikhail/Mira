import type { Finding, Severity } from '../../contracts/worker/index.ts';
/**
 * Deterministic finding order: higher severity, then path (`localeCompare`),
 * then start line.
 *
 * Path order stays locale-aware on purpose. `es-toolkit`'s `orderBy` compares
 * strings by UTF-16 code units, which disagrees with `localeCompare` for case
 * and non-ASCII paths and would change which findings survive the publication cap.
 */

export const SEVERITY_RANK: Record<Severity, number> = {
  critical: 3,
  major: 2,
  minor: 1,
};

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

/** Order findings by severity, path, then start line. Does not mutate `findings`. */
export function orderFindings(findings: readonly Finding[]): Finding[] {
  return orderByFinding(findings, (finding) => finding);
}
