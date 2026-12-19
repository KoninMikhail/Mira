/**
 * Polling consumer for one worker route queue. The source does not settle
 * deliveries; ack, reject, and release do.
 */
import type { CommandDelivery, CommandSource } from '../../../worker/ports/index.ts';
import { DEFAULT_POLL_MS } from './constants.ts';
import { sleep } from './sleep.ts';
import type { GetChannel } from './types.ts';

interface BrokerMessage {
  content: Buffer;
  fields: { redelivered: boolean };
}

export class RabbitCommandSource implements CommandSource {
  readonly #channel: GetChannel;
  readonly #queue: string;
  readonly #pollMs: number;
  #closed = false;

  constructor(options: { channel: GetChannel; queue: string; pollMs?: number }) {
    this.#channel = options.channel;
    this.#queue = options.queue;
    this.#pollMs = options.pollMs ?? DEFAULT_POLL_MS;
  }

  async take(signal: AbortSignal): Promise<CommandDelivery | undefined> {
    while (!signal.aborted) {
      const msg = await this.#channel.get(this.#queue, { noAck: false });
      if (msg)
        return this.#delivery(msg);

      await sleep(this.#pollMs, signal);
    }
    return undefined;
  }

  async close(): Promise<void> {
    if (this.#closed)
      return;

    this.#closed = true;
    await this.#channel.close();
  }

  #delivery(message: BrokerMessage): CommandDelivery {
    let settled = false;
    const settle = (): void => {
      if (settled)
        throw new Error('delivery already settled');

      settled = true;
    };
    return {
      body: message.content,
      redelivered: message.fields.redelivered,
      ack: async () => {
        settle();
        this.#channel.ack(message);
      },
      reject: async () => {
        settle();
        this.#channel.nack(message, false, false);
      },
      release: async () => {
        settle();
        this.#channel.nack(message, false, true);
      },
    };
  }
}
