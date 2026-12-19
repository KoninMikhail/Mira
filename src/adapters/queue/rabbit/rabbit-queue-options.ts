import type { PendingDedup, RabbitConnectionLike } from './types.ts';

export interface RabbitQueueOptions {
  connection: RabbitConnectionLike;
  /** Durable queue name, for example `mira.review`. */
  queueName: string;
  dedup: PendingDedup;
  /** Delay between empty polls so abort and close are noticed. Default 200ms. */
  pollMs?: number;
}
