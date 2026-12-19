import type { Finding, Severity } from '../../contracts/worker/index.ts';

/** Tally findings per severity (all buckets present, even at zero). */
export function countBySeverity(findings: readonly Finding[]): Record<Severity, number> {
  const counts: Record<Severity, number> = { critical: 0, major: 0, minor: 0 };
  for (const finding of findings) counts[finding.severity] += 1;

  return counts;
}
