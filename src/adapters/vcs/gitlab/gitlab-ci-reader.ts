/**
 * GitLab adapter for {@link VcsCiReader}: MR description + jobs of the newest
 * pipeline for a SHA, plus job traces. Thin mapping only — required-vs-manual
 * policy and log truncation live in core.
 */
import type { CiJob, PresenceSnapshot, VcsCiReader } from '../../../core/ports/index.ts';
import { GitLabClient } from './gitlab-client.ts';
import type { GitLabClientConfig, GitLabClientOptions } from './types.ts';

interface GitLabMergeRequestLite {
  description: string | null;
  sha?: string;
  state?: string;
  draft?: boolean;
  detailed_merge_status?: string;
  has_conflicts?: boolean;
  head_pipeline?: GitLabPipelineLite | null;
  project_id?: number;
}

interface GitLabPipelineLite {
  id: number;
  sha: string;
  ref?: string;
  source?: string;
  status?: string;
  project_id?: number;
}

interface GitLabJobLite {
  id: number;
  name: string;
  status: string;
  when?: string;
  allow_failure?: boolean;
}

export class GitLabCiReader implements VcsCiReader {
  readonly #client: GitLabClient;

  constructor(client: GitLabClient) {
    this.#client = client;
  }

  static fromConfig(config: GitLabClientConfig, options?: GitLabClientOptions): GitLabCiReader {
    return new GitLabCiReader(new GitLabClient(config, options));
  }

  async getPresenceSnapshot(
    projectId: string,
    mrIid: number,
    sha: string,
  ): Promise<PresenceSnapshot> {
    const encodedId = encodeURIComponent(projectId);
    const mrPath = `projects/${encodedId}/merge_requests/${String(mrIid)}`;

    const mr = await this.#client.get<GitLabMergeRequestLite>(mrPath);
    const snapshot = mrSnapshot(mr);
    const moved = mr.sha && mr.sha !== sha;
    const closed = mr.state && mr.state !== 'opened';
    if (moved || closed)
      return snapshot;

    try {
      const head = mr.head_pipeline;
      // Only the MR's current merged-result pipeline may have a synthetic SHA.
      const merged =
        head?.source === 'merge_request_event'
        && mr.sha === sha
        && head.ref === `refs/merge-requests/${String(mrIid)}/merge`;
      const pipeline =
        head && (merged || head.sha === sha)
          ? head
          : newestPipelineForSha(
              await this.#client.getAll<GitLabPipelineLite>(`${mrPath}/pipelines`),
              sha,
            );
      if (!pipeline)
        return snapshot;
      snapshot.pipelineId = pipeline.id;
      if (pipeline.status)
        snapshot.pipelineStatus = pipeline.status;
      const foreign = pipeline.project_id && mr.project_id && pipeline.project_id !== mr.project_id;
      if (foreign)
        return { ...snapshot, ciUnavailable: true };
      const path = `projects/${encodedId}/pipelines/${String(pipeline.id)}`;
      const jobs = await this.#client.getAll<GitLabJobLite>(`${path}/jobs`);
      if (pipeline.status && !['success', 'skipped'].includes(pipeline.status)) {
        // Some installations restrict bridge access. The aggregate pipeline
        // status still covers blocking downstream failures.
        const bridges = await this.#client.getAll<GitLabJobLite>(`${path}/bridges`).catch(() => []);
        jobs.push(...bridges);
      }
      snapshot.jobs = jobs.map(toCiJob);
      return snapshot;
    } catch {
      // Keep independently available MR state even if CI access is restricted.
      return { ...snapshot, ciUnavailable: true };
    }
  }

  async getJobTrace(projectId: string, jobId: number): Promise<string> {
    const encodedId = encodeURIComponent(projectId);
    return this.#client.getText(`projects/${encodedId}/jobs/${String(jobId)}/trace`);
  }
}

function mrSnapshot(mr: GitLabMergeRequestLite): PresenceSnapshot {
  return {
    description: mr.description ?? '',
    jobs: [],
    ...(mr.sha && { headSha: mr.sha }),
    ...(mr.state && { state: mr.state }),
    ...(mr.draft !== undefined && { draft: mr.draft }),
    ...(mr.detailed_merge_status && { mergeStatus: mr.detailed_merge_status }),
    ...(mr.has_conflicts !== undefined && { hasConflicts: mr.has_conflicts }),
  };
}

function newestPipelineForSha(
  pipelines: readonly GitLabPipelineLite[],
  sha: string,
): GitLabPipelineLite | undefined {
  let best: GitLabPipelineLite | undefined;
  for (const pipeline of pipelines) {
    if (pipeline.sha !== sha)
      continue;

    if (!best || pipeline.id > best.id)
      best = pipeline;
  }
  return best;
}

function toCiJob(job: GitLabJobLite): CiJob {
  return {
    id: job.id,
    name: job.name,
    status: job.status,
    when: job.when ?? 'on_success',
    allowFailure: job.allow_failure === true,
  };
}
