/**
 * GitLab adapter for the `ProjectHookAdmin` port: member projects and Mira's
 * own project webhook. Hook calls need the Maintainer role on the project.
 */
import type {
  HookSpec,
  ProjectHook,
  ProjectHookAdmin,
  ProjectRef,
} from '../../../core/ports/index.ts';
import type { GitLabClient } from './gitlab-client.ts';

/** Subset of `GET /projects?simple=true` items. */
interface GitLabProjectItem {
  id: number;
  path_with_namespace: string;
}

/** Subset of `GET /projects/:id/hooks` items. GitLab never returns `token`. */
interface GitLabHookItem {
  id: number;
  url: string;
  merge_requests_events: boolean;
  note_events: boolean;
  pipeline_events?: boolean;
  push_events: boolean;
  enable_ssl_verification: boolean;
}

function hookBody(spec: HookSpec): Record<string, unknown> {
  return {
    url: spec.url,
    token: spec.token,
    merge_requests_events: true,
    note_events: true,
    pipeline_events: true,
    push_events: false,
    enable_ssl_verification: true,
  };
}

export class GitLabHookAdmin implements ProjectHookAdmin {
  readonly #client: GitLabClient;

  constructor(client: GitLabClient) {
    this.#client = client;
  }

  async listProjects(minAccessLevel: number): Promise<ProjectRef[]> {
    const items = await this.#client.getAll<GitLabProjectItem>('projects', {
      membership: true,
      min_access_level: minAccessLevel,
      archived: false,
      simple: true,
    });
    return items.map((item) => ({ id: item.id, path: item.path_with_namespace }));
  }

  async listHooks(projectId: number): Promise<ProjectHook[]> {
    const items = await this.#client.getAll<GitLabHookItem>(`projects/${String(projectId)}/hooks`);
    return items.map((item) => ({
      id: item.id,
      url: item.url,
      mergeRequestsEvents: item.merge_requests_events,
      noteEvents: item.note_events,
      pipelineEvents: item.pipeline_events === true,
      pushEvents: item.push_events,
      enableSslVerification: item.enable_ssl_verification,
    }));
  }

  async createHook(projectId: number, spec: HookSpec): Promise<void> {
    await this.#client.post(`projects/${String(projectId)}/hooks`, hookBody(spec));
  }

  async updateHook(projectId: number, hookId: number, spec: HookSpec): Promise<void> {
    await this.#client.put(`projects/${String(projectId)}/hooks/${String(hookId)}`, hookBody(spec));
  }

  async deleteHook(projectId: number, hookId: number): Promise<void> {
    await this.#client.delete(`projects/${String(projectId)}/hooks/${String(hookId)}`);
  }
}
