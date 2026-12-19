/**
 * Deep-merge project policy: global defaults overlaid by per-project overrides
 * from `projects.<path>` (docs/03-reference/policy-config.md §4.1–§4.2).
 */
import type { ProjectPolicy } from './types.ts';

function mergeReviewOn(
  base: ProjectPolicy['reviewOn'],
  override: Partial<ProjectPolicy['reviewOn']>,
): ProjectPolicy['reviewOn'] {
  return {
    open: override.open ?? base.open,
    ready: override.ready ?? base.ready,
    push: override.push ?? base.push,
    reopen: override.reopen ?? base.reopen,
    manual: override.manual ?? base.manual,
  };
}

function mergeDecomposition(
  base: ProjectPolicy['decomposition'],
  override: Partial<ProjectPolicy['decomposition']>,
): ProjectPolicy['decomposition'] {
  return {
    mode: override.mode ?? base.mode,
  };
}

/** Merge `base` with a partial override; nested objects are merged field-wise. */
export function mergeProjectPolicy(
  base: ProjectPolicy,
  override: Partial<ProjectPolicy>,
): ProjectPolicy {
  return {
    reviewOn: override.reviewOn
      ? mergeReviewOn(base.reviewOn, override.reviewOn)
      : base.reviewOn,
    strictness: override.strictness ?? base.strictness,
    ignoredGlobs: override.ignoredGlobs ?? base.ignoredGlobs,
    decomposition: override.decomposition
      ? mergeDecomposition(base.decomposition, override.decomposition)
      : base.decomposition,
    model: override.model ?? base.model,
    locale: override.locale ?? base.locale,
  };
}
