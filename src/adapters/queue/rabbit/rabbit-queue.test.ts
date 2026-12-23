/** RabbitQueue without a broker: a fake channel records ack and nack. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { ReviewJob } from '../../../core/domain/index.ts';
import { MemoryPendingDedup } from './memory-pending-dedup.ts';
import type { QueueObserver } from './queue-observer.ts';
import { RabbitQueue } from './rabbit-queue.ts';
import type { RabbitChannelLike, RabbitConnectionLike, RabbitDelivery } from './types.ts';

function job(headSha: string): ReviewJob {
  return {
    projectId: 'group/app',
    mrIid: 7,
    headSha,
    trigger: 'poll',
    enqueuedAt: '2026-01-01T00:00:00.000Z',
  };
}

class FakeChannel implements RabbitChannelLike {
  readonly ready: RabbitDelivery[] = [];
  readonly acked: RabbitDelivery[] = [];
  readonly nacked: RabbitDelivery[] = [];
  closed = false;
  backpressure = false;

  assertQueue(): Promise<unknown> {
    return Promise.resolve({ queue: 'mira.review' });
  }

  sendToQueue(
    _queue: string,
    content: Buffer,
    options: Parameters<RabbitChannelLike['sendToQueue']>[2],
  ): boolean {
    this.ready.push({ content, properties: options });
    return !this.backpressure;
  }

  get(): Promise<RabbitDelivery | false> {
    const next = this.ready.shift();
    return Promise.resolve(next ?? false);
  }

  ack(message: RabbitDelivery): void {
    this.acked.push(message);
  }

  nack(message: RabbitDelivery, _allUpTo: boolean, requeue: boolean): void {
    this.nacked.push(message);

    if (requeue)
      this.ready.push(message);
  }

  checkQueue(): Promise<{ messageCount: number }> {
    return Promise.resolve({ messageCount: this.ready.length });
  }

  close(): Promise<void> {
    this.closed = true;
    return Promise.resolve();
  }
}

class FakeConnection implements RabbitConnectionLike {
  readonly channel = new FakeChannel();
  closed = false;

  createChannel(): Promise<RabbitChannelLike> {
    return Promise.resolve(this.channel);
  }

  close(): Promise<void> {
    this.closed = true;
    return Promise.resolve();
  }
}

async function openQueue(
  observer?: QueueObserver,
): Promise<{ queue: RabbitQueue; connection: FakeConnection }> {
  const connection = new FakeConnection();
  const queue = await RabbitQueue.open({
    connection,
    queueName: 'mira.review',
    dedup: new MemoryPendingDedup(),
    pollMs: 5,
    ...(observer && { observer }),
  });
  return { queue, connection };
}

void test('RabbitQueue: dedup rejects a second pending job with the same key', async () => {
  const { queue } = await openQueue();
  assert.equal(await queue.enqueue(job('aaa')), true);
  assert.equal(await queue.enqueue(job('aaa')), false);
  assert.equal(await queue.size(), 1);
});

void test('RabbitQueue: take does not ack until ack()', async () => {
  const { queue, connection } = await openQueue();
  await queue.enqueue(job('aaa'));

  const taken = await queue.take();
  assert.equal(taken?.headSha, 'aaa');
  assert.equal(connection.channel.acked.length, 0);
  assert.equal(await queue.enqueue(job('aaa')), false);

  await queue.ack(taken!);
  assert.equal(connection.channel.acked.length, 1);
  assert.equal(await queue.enqueue(job('aaa')), true);
});

void test('RabbitQueue: nack discards and releases the dedup claim', async () => {
  const { queue, connection } = await openQueue();
  await queue.enqueue(job('aaa'));
  const taken = await queue.take();
  await queue.nack(taken!);
  assert.equal(connection.channel.nacked.length, 1);
  assert.equal(connection.channel.ready.length, 0);
  assert.equal(await queue.enqueue(job('aaa')), true);
});

void test('RabbitQueue: close makes an empty take return undefined', async () => {
  const { queue } = await openQueue();
  queue.close();
  assert.equal(await queue.take(), undefined);
});

void test('pilot tracks one scoped intake admission through backpressure, write failure and redelivery', async () => {
  const attempts: Array<Parameters<QueueObserver['record']>> = [];
  let errors = 0;
  const { queue, connection } = await openQueue({
    observes: (project) => project === 'group/app',
    unavailable: () => {
      errors++;
    },
    record: async (...args) => {
      attempts.push(args);
      if (attempts.length <= 2)
        throw new Error('temporarily offline');
    },
  });
  connection.channel.backpressure = true;
  assert.equal(await queue.enqueue(job('a')), true);
  assert.equal(await queue.enqueue(job('a')), false);
  const taken = await queue.take();
  assert.deepEqual(taken, job('a'));
  assert.equal(errors, 2);
  assert.equal(attempts.length, 3);
  assert.equal(new Set(attempts.map((a) => a[1])).size, 1);
  assert.equal(new Set(attempts.map((a) => a[2])).size, 1);
  assert.ok(attempts[2]?.[3]);
  await queue.ack(job('a'));
  assert.equal(await queue.enqueue(job('a')), true);
  assert.notEqual(attempts.at(-1)?.[1], attempts[0]?.[1]);
  const before = attempts.length;
  await queue.enqueue({ ...job('b'), projectId: 'outside' });
  assert.equal(attempts.length, before);
});
