/**
 * Merge partial {@link ReviewResult}s from review units into one MR-level result.
 * See docs/04-architecture/decomposition-context-budget.md §4.
 */
import { maxBy, uniq, uniqBy } from 'es-toolkit';

import type { Finding, ReviewResult, Verdict } from '../../../contracts/worker/index.ts';
import { orderFindings } from './order-findings.ts';

export interface AggregateOptions {
  /** Partial results, one per reviewed unit (stable caller order). */
  results: ReviewResult[];
  /** Unit ids that were skipped entirely (optional degradation note). */
  skippedUnitIds?: string[];
  /** Extra degradation notes (e.g. ignored files, budget overflow). */
  skippedContentNotes?: string[];
}

const VERDICT_RANK: Record<Verdict, number> = {
  blockers: 3,
  risks: 2,
  ok: 1,
};

function findingSignature(finding: Finding): string {
  return `${finding.category}|${finding.filePath}|${finding.message}`;
}

function mergeFindings(results: ReviewResult[]): Finding[] {
  return orderFindings(
    uniqBy(
      results.flatMap((result) => result.findings),
      findingSignature,
    ),
  );
}

function worstVerdict(results: ReviewResult[]): Verdict {
  return maxBy(results, (result) => VERDICT_RANK[result.verdict])?.verdict ?? 'ok';
}

function mergeSummaries(results: ReviewResult[]): string {
  const parts = results.map((result) => result.summary.trim()).filter((part) => part.length > 0);

  if (parts.length === 0)
    return '';

  if (parts.length === 1)
    return parts[0] ?? '';

  return parts.map((part, index) => `[Unit ${index + 1}] ${part}`).join('\n\n');
}

function mergeDegradations(results: ReviewResult[], options: AggregateOptions): string[] {
  const notes = results.flatMap((result) => result.degradations ?? []);

  if (options.skippedContentNotes)
    notes.push(...options.skippedContentNotes);

  if (options.skippedUnitIds && options.skippedUnitIds.length > 0) {
    const ids = [...options.skippedUnitIds].sort((left, right) => left.localeCompare(right));
    notes.push(`Skipped review units: ${ids.join(', ')}`);
  }

  return uniq(notes.map((note) => note.trim()).filter((note) => note.length > 0));
}

/** Aggregate unit-level review results into a single MR-level {@link ReviewResult}. */
export function aggregateResults(options: AggregateOptions): ReviewResult {
  const { results } = options;

  if (results.length === 0) {
    const empty: ReviewResult = {
      verdict: 'ok',
      summary: '',
      findings: [],
    };
    const degradations = mergeDegradations([], options);

    if (degradations.length > 0)
      empty.degradations = degradations;

    return empty;
  }

  const merged: ReviewResult = {
    verdict: worstVerdict(results),
    summary: mergeSummaries(results),
    findings: mergeFindings(results),
  };

  const degradations = mergeDegradations(results, options);

  if (degradations.length > 0)
    merged.degradations = degradations;

  return merged;
}
