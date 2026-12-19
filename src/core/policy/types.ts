/**
 * Typed project policy and top-level policy configuration. Mirrors
 * docs/03-reference/policy-config.md §4 and docs/04-architecture/triggers.md (`review_on` rules).
 */

import type { ReviewLocale, Strictness } from '../../contracts/worker/index.ts';

export type { ReviewLocale, Strictness } from '../../contracts/worker/index.ts';

/**
 * Which MR lifecycle events enqueue a review. Maps to docs/04-architecture/triggers.md:
 * `open` = first non-draft open; `ready` = draft→ready; `push` = new commits;
 * `reopen` = MR reopened; `manual` = `@mira review` / CLI.
 */
export interface ReviewOnPolicy {
  open: boolean;
  ready: boolean;
  push: boolean;
  reopen: boolean;
  manual: boolean;
}

/** How an MR is split into review units (MVP: single unit only). */
export interface DecompositionPolicy {
  mode: 'single';
}

/** Effective review settings for one GitLab project path. */
export interface ProjectPolicy {
  reviewOn: ReviewOnPolicy;
  strictness: Strictness;
  ignoredGlobs: string[];
  decomposition: DecompositionPolicy;
  model: string;
  /** Language of fixed bot comments (verdict labels, presence lines). Default `ru`. */
  locale: ReviewLocale;
}

/** Loaded `/etc/mira/config.yml` shape. */
export interface PolicyConfig {
  defaults: ProjectPolicy;
  projects: Record<string, Partial<ProjectPolicy>>;
}
