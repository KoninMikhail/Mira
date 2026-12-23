/**
 * Shared claim of a pending {@link JobKey} so two producers do not enqueue the
 * same review while it is waiting or in flight. Released on ack and on nack.
 */
export interface PendingDedup {
  /** `true` when this caller became the owner of `key`. */
  claim(key: string): Promise<boolean>;
  release(key: string): Promise<void>;
}

export interface RabbitDelivery {
  content: Buffer;
  properties?: { headers?: Record<string, unknown> };
}

/** Narrow slice of an amqplib channel. Tests inject a fake. */
export interface RabbitChannelLike {
  assertQueue(queue: string, options: { durable: boolean }): Promise<unknown>;
  sendToQueue(
    queue: string,
    content: Buffer,
    options: {
      persistent: boolean;
      contentType: string;
      messageId: string;
      headers?: Record<string, string>;
    },
  ): boolean;
  get(queue: string, options: { noAck: boolean }): Promise<RabbitDelivery | false>;
  ack(message: RabbitDelivery): void;
  nack(message: RabbitDelivery, allUpTo: boolean, requeue: boolean): void;
  checkQueue(queue: string): Promise<{ messageCount: number }>;
  close(): Promise<void>;
}

export interface RabbitConnectionLike {
  createChannel(): Promise<RabbitChannelLike>;
  close(): Promise<void>;
}

export type ConfirmStatus = 'confirmed' | 'unroutable' | 'failed' | 'unavailable';

export interface ExchangeConfirmChannel {
  publish(
    exchange: string,
    routingKey: string,
    content: Buffer,
    options: {
      persistent: boolean;
      mandatory: boolean;
      messageId: string;
      contentType: string;
    },
  ): boolean;
  waitForConfirms(): Promise<void>;
  once(event: 'return' | 'drain', listener: (...args: unknown[]) => void): void;
  removeListener(event: 'return' | 'drain', listener: (...args: unknown[]) => void): void;
}

export interface GetChannel {
  get(
    queue: string,
    options: { noAck: false },
  ): Promise<false | { content: Buffer; fields: { redelivered: boolean } }>;
  ack(message: unknown): void;
  nack(message: unknown, allUpTo: boolean, requeue: boolean): void;
  close(): Promise<void>;
}

export interface WorkerTopologyNames {
  commandExchange: string;
  resultExchange: string;
  deadExchange: string;
  deadQueue: string;
  resultQueue: string;
  routeQueue(route: string): string;
}
