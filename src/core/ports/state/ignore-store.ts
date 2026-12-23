/**
 * Per-MR mute list for findings silenced via `@mira ignore <fingerprint>`
 * (docs/04-architecture/review-pipeline.md §6). Keyed by `(project, mr)` only — an ignore
 * persists across head SHAs, not just one review.
 */
export interface IgnoreStore {
  /** Add a finding fingerprint to the MR's ignore list (idempotent). */
  ignore(projectId: string, mrIid: number, fingerprint: string): Promise<void>;
  /** Remove a fingerprint from the MR's ignore list (no-op when absent). */
  unignore(projectId: string, mrIid: number, fingerprint: string): Promise<void>;
  /** Fingerprints currently ignored for the MR. */
  ignored(projectId: string, mrIid: number): Promise<Set<string>>;
}
