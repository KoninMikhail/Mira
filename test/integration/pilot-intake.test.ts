/** Verifies that AMQP retains the observation headers across a real producer/consumer boundary. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

import amqp from 'amqplib';

import { MemoryPendingDedup } from '../../src/adapters/queue/rabbit/memory-pending-dedup.ts';
import type { QueueObserver } from '../../src/adapters/queue/rabbit/queue-observer.ts';
import { RabbitQueue } from '../../src/adapters/queue/rabbit/rabbit-queue.ts';

const url = process.env['WORKER_IT_AMQP_URL'];
void test(
  'AMQP pilot admission and first pickup share one span ID',
  { skip: !url, timeout: 15000 },
  async () => {
    const queueName = `pilot-intake-test.${randomUUID()}`;
    const connection = await amqp.connect(url!);
    const consumer = await amqp.connect(url!);
    const calls: Array<Parameters<QueueObserver['record']>> = [];
    const options = {
      queueName,
      dedup: new MemoryPendingDedup(),
      observer: {
        observes: () => true,
        unavailable: () => assert.fail('queue observation failed'),
        record: async (...args: Parameters<QueueObserver['record']>) => {
          calls.push(args);
        },
      },
    };
    try {
      const writer = await RabbitQueue.open({ ...options, connection });
      const reader = await RabbitQueue.open({ ...options, connection: consumer });
      const job = {
        projectId: 'team/app',
        mrIid: 1,
        headSha: 'head',
        trigger: 'push' as const,
        enqueuedAt: new Date().toISOString(),
      };
      assert.equal(await writer.enqueue(job), true);
      assert.deepEqual(await reader.take(AbortSignal.timeout(3000)), job);
      await reader.ack(job);
      assert.equal(calls.length, 2);
      assert.deepEqual(calls[0], calls[1]?.slice(0, 3));
      assert.ok(calls[1]?.[3]);
    } finally {
      try {
        const ch = await connection.createChannel();
        await ch.deleteQueue(queueName);
        await ch.close();
      } finally {
        await Promise.all([connection.close(), consumer.close()]);
      }
    }
  },
);
