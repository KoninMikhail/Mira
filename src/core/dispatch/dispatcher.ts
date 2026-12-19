/**
 * Sends one worker command through the ledger, then the bus.
 * A duplicate id, missing diff refs, or a stale review head never publishes.
 */
import type { PayloadByKind, WorkerKind } from '../../contracts/worker/index.ts';
import { isPresent } from '../../shared/lib/guards/index.ts';
import type { ProjectPolicy } from '../policy/index.ts';
import type { Clock, CommandBus, CommandLedger, CommandMeta, VcsReader } from '../ports/index.ts';
import { buildCommand } from './build-command.ts';
import type { RouteSelector } from './route-selection.ts';
import type { CoreLogger } from './types.ts';

export interface DispatchRequest<K extends WorkerKind> {
  kind: K;
  commandId: string;
  projectId: string;
  mrIid: number;
  expectedHeadSha?: string;
  policy: ProjectPolicy;
  payload: PayloadByKind[K];
  meta: CommandMeta;
}

export type DispatchOutcome =
  | 'dispatched'
  | 'duplicate'
  | 'no-diff-refs'
  | 'stale-head'
  | 'bus-unavailable';

export interface DispatcherDeps {
  reader: VcsReader;
  ledger: CommandLedger;
  bus: CommandBus;
  clock: Clock;
  selectRoute: RouteSelector;
  httpUrlFor(projectPath: string): string;
  deadlineMs: Readonly<Record<WorkerKind, number>>;
  maxFindings: number;
  logger: CoreLogger;
}

export interface CommandDispatcher {
  dispatch<K extends WorkerKind>(request: DispatchRequest<K>): Promise<DispatchOutcome>;
}

export function createDispatcher(deps: DispatcherDeps): CommandDispatcher {
  return {
    async dispatch<K extends WorkerKind>(request: DispatchRequest<K>): Promise<DispatchOutcome> {
      const existing = await deps.ledger.get(request.commandId);
      if (isPresent(existing))
        return 'duplicate';

      const refs = await deps.reader.getDiffRefs(request.projectId, request.mrIid);
      if (!isPresent(refs)) {
        deps.logger.warn('dispatch.no_diff_refs', {
          command_id: request.commandId,
          kind: request.kind,
        });
        return 'no-diff-refs';
      }

      const expectedHeadSha = request.expectedHeadSha;
      if (isPresent(expectedHeadSha) && expectedHeadSha !== refs.headSha) {
        deps.logger.info('dispatch.stale_head', {
          command_id: request.commandId,
          expected: expectedHeadSha,
          actual: refs.headSha,
        });
        return 'stale-head';
      }

      const mr = await deps.reader.getMrContext(request.projectId, request.mrIid);
      const selected = deps.selectRoute(request.projectId, request.policy);
      const now = deps.clock.now();
      const command = buildCommand({
        kind: request.kind,
        commandId: request.commandId,
        attempt: 1,
        now,
        deadlineMs: deps.deadlineMs[request.kind],
        route: selected.route,
        model: selected.model,
        headSha: refs.headSha,
        mr,
        diffRefs: refs,
        httpUrl: deps.httpUrlFor(request.projectId),
        policy: request.policy,
        maxFindings: deps.maxFindings,
        payload: request.payload,
      });
      const inserted = await deps.ledger.insert(command, request.meta, now);
      if (inserted === 'exists')
        return 'duplicate';

      const status = await deps.bus.publish(command);
      if (status !== 'confirmed') {
        deps.logger.error('dispatch.bus_failed', {
          command_id: request.commandId,
          kind: request.kind,
          status,
        });
        return 'bus-unavailable';
      }

      deps.logger.info('dispatch.sent', {
        command_id: request.commandId,
        kind: request.kind,
        route: selected.route,
        model: selected.model,
        attempt: 1,
      });
      return 'dispatched';
    },
  };
}
