import type { CoreLogger } from '../dispatch/index.ts';
import type { HookSpec, ProjectHookAdmin } from '../ports/index.ts';
import type { MembershipCache } from './membership.ts';

export interface ReconcileState {
  /** Project ids whose hook token this process wrote while they stayed in the Maintainer set. */
  synced: Set<number>;
}

export interface ReconcileDeps {
  admin: ProjectHookAdmin;
  spec: HookSpec;
  membership: MembershipCache;
  state: ReconcileState;
  logger: CoreLogger;
}
