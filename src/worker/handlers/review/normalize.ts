/**
 * Normalize review findings: path filters, strictness thresholds, dedup, and cap.
 * See docs/04-architecture/review-pipeline.md §5–§6.
 */
import { uniqBy } from 'es-toolkit';

import type { Finding, Severity, Strictness } from '../../../contracts/worker/index.ts';
import { SEVERITY_RANK } from './constants.ts';
import { findingFingerprint } from './fingerprint.ts';
import { matchesAny } from './glob.ts';
import { orderByFinding } from './order.ts';

/** A finding with its stable dedup/publication fingerprint. */
export interface NormalizedFinding {
  finding: Finding;
  fingerprint: string;
}

/** Counts of findings removed at each normalization stage (observability). */
export interface NormalizeDropped {
  byGlob: number;
  bySeverity: number;
  byDedup: number;
  byCap: number;
}

export interface NormalizeResult {
  findings: NormalizedFinding[];
  dropped: NormalizeDropped;
}

export interface NormalizeOptions {
  strictness: Strictness;
  ignoredGlobs: string[];
  /** When set, keep at most this many findings (top by severity). Omit for no cap. */
  maxFindings?: number;
}

/**
 * Minimum severity rank kept per strictness (docs/04-architecture/review-pipeline.md):
 *
 * - `strict` / `balanced` — all severities (`critical`, `major`, `minor`). Noise / unlikely risks are
 *   not emitted by the prompt, so `balanced` no longer drops a quieter bucket.
 * - `lenient` — only `critical` and `major`
 */
const MIN_SEVERITY_RANK: Record<Strictness, number> = {
  strict: SEVERITY_RANK.minor,
  balanced: SEVERITY_RANK.minor,
  lenient: SEVERITY_RANK.major,
};

function passesSeverityThreshold(severity: Severity, strictness: Strictness): boolean {
  return SEVERITY_RANK[severity] >= MIN_SEVERITY_RANK[strictness];
}

/**
 * Filter, deduplicate, order, and optionally cap findings for publication.
 * Pure: does not mutate input findings or the domain {@link Finding} type.
 */
export function normalizeFindings(findings: Finding[], options: NormalizeOptions): NormalizeResult {
  const dropped: NormalizeDropped = {
    byGlob: 0,
    bySeverity: 0,
    byDedup: 0,
    byCap: 0,
  };

  const afterFilters: Finding[] = [];

  for (const finding of findings) {
    if (matchesAny(finding.filePath, options.ignoredGlobs)) {
      dropped.byGlob += 1;
      continue;
    }

    if (!passesSeverityThreshold(finding.severity, options.strictness)) {
      dropped.bySeverity += 1;
      continue;
    }

    afterFilters.push(finding);
  }

  const tagged = afterFilters.map((finding) => ({
    finding,
    fingerprint: findingFingerprint(finding),
  }));
  const unique = uniqBy(tagged, (item) => item.fingerprint);
  dropped.byDedup = tagged.length - unique.length;
  const deduped = orderByFinding(unique, (item) => item.finding);

  if (options.maxFindings !== undefined && deduped.length > options.maxFindings) {
    dropped.byCap = deduped.length - options.maxFindings;
    return {
      findings: deduped.slice(0, options.maxFindings),
      dropped,
    };
  }

  return { findings: deduped, dropped };
}
