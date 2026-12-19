import type { HookSpec } from './hook-spec.ts';
import type { ProjectHook } from './project-hook.ts';
import type { ProjectRef } from './project-ref.ts';

/** Project webhook administration under the bot token. Hook calls need Maintainer. */
export interface ProjectHookAdmin {
  /** Non-archived projects where the bot has at least `minAccessLevel`. */
  listProjects(minAccessLevel: number): Promise<ProjectRef[]>;
  listHooks(projectId: number): Promise<ProjectHook[]>;
  createHook(projectId: number, spec: HookSpec): Promise<void>;
  updateHook(projectId: number, hookId: number, spec: HookSpec): Promise<void>;
  deleteHook(projectId: number, hookId: number): Promise<void>;
}
