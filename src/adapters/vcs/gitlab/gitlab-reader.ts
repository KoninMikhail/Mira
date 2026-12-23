/**
 * GitLab read adapter implementing the `VcsReader` port over REST v4.
 *
 * Returns MR metadata plus the changed-files list only. The unified diff is
 * intentionally NOT fetched here — per docs/03-reference/integrations-api §2/§6 the diff is
 * taken locally from a git checkout (`git diff target...source`) in a later
 * task. Keeping this adapter thin and deterministic.
 */
import type { ChangedFile, DiffRefs } from '../../../contracts/worker/index.ts';
import type { MrContext, VcsReader } from '../../../core/ports/index.ts';
import { GitLabApiError } from './gitlab-api-error.ts';
import { GitLabClient } from './gitlab-client.ts';
import type { GitLabClientConfig, GitLabClientOptions } from './types.ts';

/** Subset of `GET /projects/:id/merge_requests/:iid` we depend on. */
interface GitLabMergeRequest {
  title: string;
  description: string | null;
  source_branch: string;
  target_branch: string;
  sha: string | null;
  diff_refs: GitLabDiffRefs | null;
}

type GitLabDiffRefs = {
  base_sha: string | null;
  start_sha: string | null;
  head_sha: string | null;
};

function hasCompleteDiffRefs(
  refs: GitLabDiffRefs | null,
): refs is { base_sha: string; start_sha: string; head_sha: string } {
  return !!refs && refs.base_sha !== null && refs.start_sha !== null && refs.head_sha !== null;
}

/** Diff anchors needed to post inline (diff-positioned) discussions. */
export type MrDiffRefs = DiffRefs;

/** A single entry from `GET /projects/:id/merge_requests/:iid/diffs`. */
interface GitLabMrDiff {
  old_path: string;
  new_path: string;
  new_file: boolean;
  renamed_file: boolean;
  deleted_file: boolean;
  diff: string;
  collapsed?: boolean;
  too_large?: boolean;
}

/**
 * Subset of the legacy `GET /projects/:id/merge_requests/:iid/changes` response.
 * Per-file entries share the shape of {@link GitLabMrDiff}; used only as a
 * fallback when `/diffs` is unavailable.
 */
interface GitLabMrChanges {
  changes?: GitLabMrDiff[];
}

// GitLab emits this notice (instead of a textual hunk) for binary changes.
const BINARY_NOTICE = /^Binary files .* differ$/m;

export class GitLabReader implements VcsReader {
  readonly #client: GitLabClient;

  constructor(client: GitLabClient) {
    this.#client = client;
  }

  /** Convenience factory wiring a `GitLabClient` from plain config. */
  static fromConfig(config: GitLabClientConfig, options?: GitLabClientOptions): GitLabReader {
    return new GitLabReader(new GitLabClient(config, options));
  }

  async getMrContext(projectId: string, mrIid: number): Promise<MrContext> {
    // Project id may be a numeric id or a `group/sub/project` path.
    const encodedId = encodeURIComponent(projectId);
    const mrPath = `projects/${encodedId}/merge_requests/${String(mrIid)}`;

    const mr = await this.#client.get<GitLabMergeRequest>(mrPath);
    const diffs = await this.#fetchChangedFiles(mrPath);

    return {
      projectId,
      mrIid,
      title: mr.title,
      description: mr.description ?? '',
      sourceBranch: mr.source_branch,
      targetBranch: mr.target_branch,
      headSha: mr.sha ?? mr.diff_refs?.head_sha ?? '',
      changedFiles: diffs.map(toChangedFile),
    };
  }

  async getMrDescription(projectId: string, mrIid: number): Promise<string> {
    const mr = await this.#client.get<GitLabMergeRequest>(
      `projects/${encodeURIComponent(projectId)}/merge_requests/${String(mrIid)}`,
    );
    if (mr.description === null)
      return '';
    if (typeof mr.description !== 'string')
      throw new Error('GitLab did not return the MR description');
    return mr.description;
  }

  /**
   * Fetch the MR diff anchors (`base_sha`/`start_sha`/`head_sha`) required to
   * post inline discussions. Returns `undefined` when GitLab has not computed
   * the diff refs yet (any sha missing), so callers fall back to general notes.
   */
  async getDiffRefs(projectId: string, mrIid: number): Promise<MrDiffRefs | undefined> {
    const encodedId = encodeURIComponent(projectId);
    const mr = await this.#client.get<GitLabMergeRequest>(
      `projects/${encodedId}/merge_requests/${String(mrIid)}`,
    );
    const refs = mr.diff_refs;

    if (!hasCompleteDiffRefs(refs))
      return undefined;

    return { baseSha: refs.base_sha, startSha: refs.start_sha, headSha: refs.head_sha };
  }

  /**
   * Fetch the MR's changed-files list. Prefers the paginated `/diffs` endpoint,
   * but falls back to the legacy single-shot `/changes` endpoint when `/diffs`
   * answers with a server error — observed on GitLab 17.8.x, where `/diffs`
   * returns HTTP 500 while `/changes` (deprecated) still works.
   */
  async #fetchChangedFiles(mrPath: string): Promise<GitLabMrDiff[]> {
    try {
      return await this.#client.getAll<GitLabMrDiff>(`${mrPath}/diffs`);
    } catch (error) {
      if (error instanceof GitLabApiError && error.status >= 500) {
        const changes = await this.#client.get<GitLabMrChanges>(`${mrPath}/changes`);
        return changes.changes ?? [];
      }

      throw error;
    }
  }

  /** Username of the token owner (bot account). Used to ignore Mira's own notes. */
  async getAuthenticatedUsername(): Promise<string> {
    const user = await this.#client.get<{ username?: string }>('user');
    const username = user.username;

    if (!username?.trim())
      throw new Error('GitLab /user did not return a username');

    return username;
  }
}

function toChangedFile(diff: GitLabMrDiff): ChangedFile {
  const file: ChangedFile = {
    path: diff.new_path,
    isBinary: deriveIsBinary(diff),
    isNew: diff.new_file,
    isDeleted: diff.deleted_file,
  };

  // Only set `oldPath` for genuine renames (exactOptionalPropertyTypes: no undefined).
  if (diff.renamed_file && diff.old_path !== diff.new_path)
    file.oldPath = diff.old_path;

  return file;
}

function deriveIsBinary(diff: GitLabMrDiff): boolean {
  const text = diff.diff;

  // Most reliable signal: the explicit binary notice.
  if (BINARY_NOTICE.test(text))
    return true;

  // Body excluded due to size limits — unknown, not a binary signal.
  if (diff.collapsed === true || diff.too_large === true)
    return false;

  // A pure rename legitimately carries no diff body.
  if (diff.renamed_file && text.trim() === '')
    return false;

  // Otherwise an empty diff body on a real change is GitLab's binary indicator.
  return text.trim() === '';
}
