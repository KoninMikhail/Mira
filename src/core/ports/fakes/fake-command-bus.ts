import type { WorkerCommand } from '../../../contracts/worker/index.ts';
import type { BusStatus, CommandBus } from '../commands/index.ts';

function clone<T>(value: T): T {
  return structuredClone(value);
}

/** Records published commands. `status` is the result of the next {@link publish}. */
export class FakeCommandBus implements CommandBus {
  readonly published: WorkerCommand[] = [];
  status: BusStatus = 'confirmed';

  publish(command: WorkerCommand): Promise<BusStatus> {
    this.published.push(clone(command));
    return Promise.resolve(this.status);
  }
}
