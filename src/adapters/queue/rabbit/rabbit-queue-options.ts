import type { QueueObserver } from './queue-observer.ts';
import type { PendingDedup, RabbitConnectionLike } from './types.ts';

export interface RabbitQueueOptions {
  connection: RabbitConnectionLike;
  /** Durable queue name, for example `mira.review`. */
  queueName: string;
  dedup: PendingDedup;
  observer?: QueueObserver;
  /** Delay between empty polls so abort and close are noticed. Default 200ms. */
  pollMs?: number;
}
