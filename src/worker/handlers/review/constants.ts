import type { Severity } from '../../../contracts/worker/index.ts';

/** Suggested cap when callers derive options from {@link ProjectPolicy}. */
export const DEFAULT_MAX_FINDINGS = 50;

export const EMPTY_REVIEW_SUMMARY = 'No reviewable changes (all files ignored or empty diff).';

export const SEVERITY_RANK: Record<Severity, number> = {
  critical: 3,
  major: 2,
  minor: 1,
};
