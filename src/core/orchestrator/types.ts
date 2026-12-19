import type { WorkerKind } from '../../contracts/worker/index.ts';
import type { CoreLogger } from '../dispatch/index.ts';
import type { Clock, CommandBus, CommandLedger } from '../ports/index.ts';
import type { ResultHandler } from './handle-result.ts';

export interface SweeperDeps {
  ledger: CommandLedger;
  bus: CommandBus;
  handler: ResultHandler;
  clock: Clock;
  deadlineMs: Readonly<Record<WorkerKind, number>>;
  graceMs: number;
  batch: number;
  logger: CoreLogger;
}
