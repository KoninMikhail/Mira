/**
 * RabbitMQ work queue for {@link ReviewJob}. `take` does not acknowledge:
 * the worker calls {@link RabbitQueue.ack} after the handler succeeds, or
 * {@link RabbitQueue.nack} when the handler throws (discard, no requeue).
 * A process crash before ack returns the message to the queue.
 *
 * Dedup of a pending key is {@link PendingDedup}, not a Rabbit feature.
 */
import type { JobKey, ReviewJob } from '../../../core/domain/index.ts';
import type { Queue } from '../../../core/ports/index.ts';
import { DEFAULT_POLL_MS } from './constants.ts';
import type { RabbitQueueOptions } from './rabbit-queue-options.ts';
import { sleep } from './sleep.ts';
import type {
  PendingDedup,
  RabbitChannelLike,
  RabbitConnectionLike,
  RabbitDelivery,
} from './types.ts';

function jobKeyOf(key: JobKey): string {
  return `${key.projectId}\u0000${String(key.mrIid)}\u0000${key.headSha}`;
}

export class RabbitQueue implements Queue {
  private readonly connection: RabbitConnectionLike;
  private readonly queueName: string;
  private readonly dedup: PendingDedup;
  private readonly pollMs: number;
  private channel: RabbitChannelLike | undefined;
  private readonly inflight = new Map<string, RabbitDelivery>();
  private chain: Promise<unknown> = Promise.resolve();
  private closed = false;

  private constructor(options: RabbitQueueOptions, channel: RabbitChannelLike) {
    this.connection = options.connection;
    this.queueName = options.queueName;
    this.dedup = options.dedup;
    this.pollMs = options.pollMs ?? DEFAULT_POLL_MS;
    this.channel = channel;
  }

  static async open(options: RabbitQueueOptions): Promise<RabbitQueue> {
    const channel = await options.connection.createChannel();
    await channel.assertQueue(options.queueName, { durable: true });
    return new RabbitQueue(options, channel);
  }

  async enqueue(job: ReviewJob): Promise<boolean> {
    if (this.closed)
      return false;

    const key = jobKeyOf(job);
    const claimed = await this.dedup.claim(key);

    if (!claimed)
      return false;

    try {
      const published = await this.exclusive(() => {
        const channel = this.requireChannel();
        return Promise.resolve(
          channel.sendToQueue(this.queueName, Buffer.from(JSON.stringify(job)), {
            persistent: true,
            contentType: 'application/json',
            messageId: key,
          }),
        );
      });

      if (!published) {
        await this.dedup.release(key);
        return false;
      }

      return true;
    } catch (err) {
      await this.dedup.release(key);
      throw err;
    }
  }

  async dequeue(): Promise<ReviewJob | undefined> {
    return this.take();
  }

  async size(): Promise<number> {
    const reply = await this.exclusive(() => this.requireChannel().checkQueue(this.queueName));
    return reply.messageCount;
  }

  /**
   * Next job, leaving it unacked. `undefined` when closed and empty, or when
   * `signal` aborts.
   */
  async take(signal?: AbortSignal): Promise<ReviewJob | undefined> {
    while (!this.closed) {
      if (signal?.aborted)
        return undefined;

      const job = await this.exclusive(() => this.pullOne());

      if (job)
        return job;

      if (this.closed || signal?.aborted)
        return undefined;

      await sleep(this.pollMs, signal);
    }
    return undefined;
  }

  /** Confirm a job taken by this process. */
  async ack(job: ReviewJob): Promise<void> {
    const key = jobKeyOf(job);
    const message = this.inflight.get(key);

    if (!message)
      throw new Error(`rabbit ack: no in-flight delivery for ${key}`);

    await this.exclusive(() => {
      this.requireChannel().ack(message);
      return Promise.resolve();
    });
    this.inflight.delete(key);
    await this.dedup.release(key);
  }

  /** Drop a failed job. The broker does not requeue it. */
  async nack(job: ReviewJob): Promise<void> {
    const key = jobKeyOf(job);
    const message = this.inflight.get(key);

    if (!message)
      throw new Error(`rabbit nack: no in-flight delivery for ${key}`);

    await this.exclusive(() => {
      this.requireChannel().nack(message, false, false);
      return Promise.resolve();
    });
    this.inflight.delete(key);
    await this.dedup.release(key);
  }

  /** Stop {@link take}. The connection stays up until {@link quit}. */
  close(): void {
    this.closed = true;
  }

  async quit(): Promise<void> {
    this.close();
    const channel = this.channel;
    this.channel = undefined;

    if (channel)
      await channel.close();

    await this.connection.close();
  }

  private async pullOne(): Promise<ReviewJob | undefined> {
    if (this.closed)
      return undefined;

    const message = await this.requireChannel().get(this.queueName, { noAck: false });

    if (message === false)
      return undefined;

    let job: ReviewJob;
    try {
      job = JSON.parse(message.content.toString('utf8')) as ReviewJob;
    } catch {
      this.requireChannel().nack(message, false, false);
      return undefined;
    }
    this.inflight.set(jobKeyOf(job), message);
    return job;
  }

  private requireChannel(): RabbitChannelLike {
    if (!this.channel)
      throw new Error('rabbit channel is closed');

    return this.channel;
  }

  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.then(
      () => {},
      () => {},
    );
    return run;
  }
}
