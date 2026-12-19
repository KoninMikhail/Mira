/**
 * One reconcile pass: refresh membership, then bring every project where the
 * bot is Maintainer to exactly one Mira hook. One project's failure does not
 * stop the others.
 */
import { errorMessage } from '../../shared/lib/errors/index.ts';
import { GUEST_ACCESS, MAINTAINER_ACCESS, type ProjectRef } from '../ports/index.ts';
import { decideHookActions } from './decide-hook.ts';
import type { ReconcileDeps } from './types.ts';

export interface ReconcileCounts {
  projects: number;
  created: number;
  updated: number;
  deleted: number;
  unchanged: number;
  failed: number;
}

export async function reconcileOnce(deps: ReconcileDeps): Promise<ReconcileCounts | undefined> {
  let members: ProjectRef[];
  let maintained: ProjectRef[];
  try {
    members = await deps.admin.listProjects(GUEST_ACCESS);
    maintained = await deps.admin.listProjects(MAINTAINER_ACCESS);
  } catch (error) {
    deps.logger.warn('hooks.reconcile.list_failed', { error: errorMessage(error) });
    return undefined;
  }

  deps.membership.replace(members);

  const maintainedIds = new Set(maintained.map((project) => project.id));
  for (const id of deps.state.synced) if (!maintainedIds.has(id))
    deps.state.synced.delete(id);

  const counts: ReconcileCounts = {
    projects: maintained.length,
    created: 0,
    updated: 0,
    deleted: 0,
    unchanged: 0,
    failed: 0,
  };

  for (const project of maintained)
    try {
      const hooks = await deps.admin.listHooks(project.id);
      const actions = decideHookActions({
        hooks,
        url: deps.spec.url,
        synced: deps.state.synced.has(project.id),
      });
      if (actions.length === 0) {
        counts.unchanged += 1;
        continue;
      }
      for (const action of actions)
        switch (action.kind) {
          case 'create': {
            await deps.admin.createHook(project.id, deps.spec);
            counts.created += 1;
            deps.state.synced.add(project.id);
            break;
          }
          case 'update': {
            await deps.admin.updateHook(project.id, action.hookId, deps.spec);
            counts.updated += 1;
            deps.state.synced.add(project.id);
            break;
          }
          case 'delete': {
            await deps.admin.deleteHook(project.id, action.hookId);
            counts.deleted += 1;
            break;
          }
        }
    } catch (error) {
      counts.failed += 1;
      deps.logger.warn('hooks.reconcile.project_failed', {
        project: project.path,
        error: errorMessage(error),
      });
    }

  deps.logger.info('hooks.reconcile', { ...counts });
  return counts;
}
