/**
 * In-memory command source. A delivery settles once; release queues the same
 * body again with `redelivered: true`.
 */
import { isPresent } from '../../shared/lib/guards/index.ts';
import type { CommandDelivery, CommandSource } from '../ports/index.ts';

interface Queued {
  body: Buffer;
  redelivered: boolean;
}

interface Waiter {
  resolve: (delivery: CommandDelivery | undefined) => void;
  signal: AbortSignal;
  onAbort: () => void;
  settled: boolean;
}

export class InMemoryCommandSource implements CommandSource {
  readonly acked: Buffer[] = [];
  readonly rejected: Buffer[] = [];
  readonly released: Buffer[] = [];
  readonly #queue: Queued[] = [];
  readonly #waiters: Waiter[] = [];

  push(body: Buffer, options?: { redelivered?: boolean }): void {
    const item: Queued = { body, redelivered: options?.redelivered ?? false };
    const waiter = this.#waiters.shift();
    if (!isPresent(waiter)) {
      this.#queue.push(item);
      return;
    }
    this.#finish(waiter, this.#delivery(item));
  }

  take(signal: AbortSignal): Promise<CommandDelivery | undefined> {
    if (signal.aborted)
      return Promise.resolve(undefined);
    const next = this.#queue.shift();
    if (isPresent(next))
      return Promise.resolve(this.#delivery(next));
    return new Promise((resolve) => {
      const waiter: Waiter = {
        resolve,
        signal,
        onAbort: () => {},
        settled: false,
      };
      waiter.onAbort = () => {
        this.#finish(waiter, undefined);
      };
      this.#waiters.push(waiter);
      signal.addEventListener('abort', waiter.onAbort);
      if (signal.aborted)
        waiter.onAbort();
    });
  }

  close(): Promise<void> {
    return Promise.resolve();
  }

  #finish(waiter: Waiter, delivery: CommandDelivery | undefined): void {
    if (waiter.settled)
      return;
    waiter.settled = true;
    const index = this.#waiters.indexOf(waiter);
    if (index >= 0)
      this.#waiters.splice(index, 1);
    waiter.signal.removeEventListener('abort', waiter.onAbort);
    waiter.resolve(delivery);
  }

  #delivery(item: Queued): CommandDelivery {
    let settled = false;
    const settle = (bucket: Buffer[]): void => {
      if (settled)
        throw new Error('delivery already settled');
      settled = true;
      bucket.push(item.body);
    };
    return {
      body: item.body,
      redelivered: item.redelivered,
      ack: () => {
        settle(this.acked);
        return Promise.resolve();
      },
      reject: () => {
        settle(this.rejected);
        return Promise.resolve();
      },
      release: () => {
        settle(this.released);
        this.push(item.body, { redelivered: true });
        return Promise.resolve();
      },
    };
  }
}
