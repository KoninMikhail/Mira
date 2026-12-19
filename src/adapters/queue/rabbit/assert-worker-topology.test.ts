/** Worker topology names and the assert order from 02-SPEC.md. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assertWorkerTopology } from './assert-worker-topology.ts';
import type { TopologyChannel } from './topology-channel.ts';
import { workerTopologyNames } from './worker-topology-names.ts';

class FakeTopologyChannel implements TopologyChannel {
  readonly calls: string[] = [];

  assertExchange(
    name: string,
    type: 'direct' | 'fanout',
    options: { durable: boolean },
  ): Promise<unknown> {
    const durability = options.durable
      ? 'durable'
      : 'transient';
    this.calls.push(`exchange ${name} ${type} ${durability}`);
    return Promise.resolve();
  }

  assertQueue(
    name: string,
    options: { durable: boolean; arguments?: Record<string, unknown> },
  ): Promise<unknown> {
    const durability = options.durable
      ? 'durable'
      : 'transient';
    const deadLetter = options.arguments?.['x-dead-letter-exchange'];
    const suffix = typeof deadLetter === 'string'
      ? ` x-dead-letter-exchange=${deadLetter}`
      : '';
    this.calls.push(`queue ${name} ${durability}${suffix}`);
    return Promise.resolve();
  }

  bindQueue(queue: string, exchange: string, routingKey: string): Promise<unknown> {
    const key = routingKey === ''
      ? "''"
      : routingKey;
    this.calls.push(`bind ${queue} ${exchange} ${key}`);
    return Promise.resolve();
  }
}

void test('assertWorkerTopology declares exchanges, queues, and bindings in order', async () => {
  const channel = new FakeTopologyChannel();
  const names = workerTopologyNames('mira');

  await assertWorkerTopology(channel, names, ['default', 'deepseek']);

  assert.deepEqual(channel.calls, [
    'exchange mira.worker.dlx fanout durable',
    'queue mira.worker.dead durable',
    "bind mira.worker.dead mira.worker.dlx ''",
    'exchange mira.worker.commands direct durable',
    'exchange mira.worker.results direct durable',
    'queue mira.core.results durable',
    'bind mira.core.results mira.worker.results result',
    'queue mira.worker.route.default durable x-dead-letter-exchange=mira.worker.dlx',
    'bind mira.worker.route.default mira.worker.commands default',
    'queue mira.worker.route.deepseek durable x-dead-letter-exchange=mira.worker.dlx',
    'bind mira.worker.route.deepseek mira.worker.commands deepseek',
  ]);
});

void test('assertWorkerTopology rejects an invalid route before any channel call', async () => {
  const channel = new FakeTopologyChannel();
  const names = workerTopologyNames('mira');

  await assert.rejects(
    () => assertWorkerTopology(channel, names, ['Bad Route']),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, 'Invalid worker route "Bad Route"');
      return true;
    },
  );
  assert.deepEqual(channel.calls, []);
});
