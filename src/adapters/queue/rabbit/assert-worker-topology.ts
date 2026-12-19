/**
 * Worker exchanges, queues, and bindings. Assert is idempotent when the
 * objects already exist with the same arguments.
 */
import { ROUTE_NAME_PATTERN } from '../../../contracts/worker/index.ts';
import { RESULT_ROUTING_KEY } from './constants.ts';
import type { TopologyChannel } from './topology-channel.ts';
import type { WorkerTopologyNames } from './types.ts';

export async function assertWorkerTopology(
  channel: TopologyChannel,
  names: WorkerTopologyNames,
  routes: readonly string[],
): Promise<void> {
  for (const route of routes)
    if (!ROUTE_NAME_PATTERN.test(route))
      throw new Error(`Invalid worker route "${route}"`);

  await channel.assertExchange(names.deadExchange, 'fanout', { durable: true });
  await channel.assertQueue(names.deadQueue, { durable: true });
  await channel.bindQueue(names.deadQueue, names.deadExchange, '');
  await channel.assertExchange(names.commandExchange, 'direct', { durable: true });
  await channel.assertExchange(names.resultExchange, 'direct', { durable: true });
  await channel.assertQueue(names.resultQueue, { durable: true });
  await channel.bindQueue(names.resultQueue, names.resultExchange, RESULT_ROUTING_KEY);

  for (const route of routes) {
    const queue = names.routeQueue(route);
    await channel.assertQueue(queue, {
      durable: true,
      arguments: { 'x-dead-letter-exchange': names.deadExchange },
    });
    await channel.bindQueue(queue, names.commandExchange, route);
  }
}
