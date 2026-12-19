import type { WorkerCommand } from '../../../contracts/worker/index.ts';
import type { BusStatus } from './bus-status.ts';

export interface CommandBus {
  publish(command: WorkerCommand): Promise<BusStatus>;
}
