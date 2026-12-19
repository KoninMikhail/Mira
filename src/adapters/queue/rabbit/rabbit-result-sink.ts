import type { WorkerResult } from '../../../contracts/worker/index.ts';
/**
 * Publishes one worker result and waits for the broker confirm.
 * Callers share one channel, so publishes are serialized. A `return` event
 * cannot be attributed to a message when publishes overlap.
 */
import { encodeResult } from '../../../contracts/worker/index.ts';
import type { ResultSink } from '../../../worker/ports/index.ts';
import { ResultPublishError } from '../../../worker/ports/index.ts';
import { RESULT_ROUTING_KEY } from './constants.ts';
import { publishConfirmed } from './publish-confirmed.ts';
import type { ExchangeConfirmChannel, WorkerTopologyNames } from './types.ts';

type ClosableConfirmChannel = ExchangeConfirmChannel & { close(): Promise<void> };

export class RabbitResultSink implements ResultSink {
  readonly #channel: ClosableConfirmChannel;
  readonly #names: WorkerTopologyNames;
  #tail: Promise<void> = Promise.resolve();
  #closed = false;

  constructor(options: { channel: ClosableConfirmChannel; names: WorkerTopologyNames }) {
    this.#channel = options.channel;
    this.#names = options.names;
  }

  publish(result: WorkerResult): Promise<void> {
    const run = (): Promise<void> => this.#publishOne(result);
    const pending = this.#tail.then(run, run);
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

  async #publishOne(result: WorkerResult): Promise<void> {
    const body = encodeResult(result);
    const status = await publishConfirmed(this.#channel, {
      exchange: this.#names.resultExchange,
      routingKey: RESULT_ROUTING_KEY,
      body,
      messageId: result.commandId,
    });
    if (status === 'confirmed')
      return;

    throw new ResultPublishError(status, `result publish ${status}`);
  }
}
