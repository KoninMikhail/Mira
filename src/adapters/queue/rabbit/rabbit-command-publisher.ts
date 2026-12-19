import type { WorkerCommand } from '../../../contracts/worker/index.ts';
/**
 * Publishes one worker command and waits for the broker confirm.
 * Callers share one channel, so publishes are serialized. A `return` event
 * cannot be attributed to a message when publishes overlap.
 */
import { encodeCommand } from '../../../contracts/worker/index.ts';
import { publishConfirmed } from './publish-confirmed.ts';
import type { ConfirmStatus, ExchangeConfirmChannel, WorkerTopologyNames } from './types.ts';

type ClosableConfirmChannel = ExchangeConfirmChannel & { close(): Promise<void> };

export class RabbitCommandPublisher {
  readonly #channel: ClosableConfirmChannel;
  readonly #names: WorkerTopologyNames;
  #tail: Promise<void> = Promise.resolve();
  #closed = false;

  constructor(options: { channel: ClosableConfirmChannel; names: WorkerTopologyNames }) {
    this.#channel = options.channel;
    this.#names = options.names;
  }

  publish(command: WorkerCommand): Promise<ConfirmStatus> {
    const pending = this.#tail.then(() =>
      publishConfirmed(this.#channel, {
        exchange: this.#names.commandExchange,
        routingKey: command.route,
        body: encodeCommand(command),
        messageId: command.commandId,
      }),
    );
    this.#tail = pending.then(
      () => {},
      () => {},
    );
    return pending;
  }

  async close(): Promise<void> {
    if (this.#closed)
      return;

    this.#closed = true;
    await this.#channel.close();
  }
}
