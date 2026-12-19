/**
 * Position of an inline (diff-anchored) discussion. Mirrors the GitLab REST
 * `position` object (docs/03-reference/integrations-api.md §3). At least one of
 * `newLine`/`oldLine` must be set.
 */
export interface InlinePosition {
  baseSha: string;
  startSha: string;
  headSha: string;
  newPath: string;
  oldPath?: string;
  newLine?: number;
  oldLine?: number;
}
