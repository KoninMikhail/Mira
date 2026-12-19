/**
 * One command through real RabbitMQ. Skipped unless WORKER_IT_AMQP_URL is set,
 * so `npm test` stays green. Run it only against the dev broker.
 */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import {
  RabbitCommandSource,
  RabbitResultSink,
  assertWorkerTopology,
  publishConfirmed,
  workerTopologyNames,
  type WorkerTopologyNames,
} from '../../src/adapters/queue/rabbit/index.ts';
import { sampleDescribeCommand } from '../../src/contracts/worker/fixtures.ts';
import { decodeResult, encodeCommand, type WorkerKind } from '../../src/contracts/worker/index.ts';
import { disabledLlm, disabledWorkspaces } from '../../src/entrypoints/worker/providers.ts';
import type { WorkerLogger } from '../../src/worker/ports/observability.ts';
import {
  createRegistry,
  executeCommand,
  runWorkerLoop,
  type KindHandler,
} from '../../src/worker/runtime/index.ts';
import { FakeHarnessCatalog } from '../../src/worker/testing/fakes.ts';

const ROUTE = 'itroute';
const RESULT_WAIT_MS = 10_000;

function isPresent<T>(value: T | undefined): value is T {
  return value !== undefined;
}

interface BrokerMessage {
  content: Buffer;
  fields: { redelivered: boolean };
}

interface BrokerChannel {
  assertExchange(
    name: string,
    type: 'direct' | 'fanout',
    options: { durable: boolean },
  ): Promise<unknown>;
  assertQueue(
    name: string,
    options: { durable: boolean; arguments?: Record<string, unknown> },
  ): Promise<unknown>;
  bindQueue(queue: string, exchange: string, routingKey: string): Promise<unknown>;
  get(queue: string, options: { noAck: false }): Promise<false | BrokerMessage>;
  ack(message: BrokerMessage): void;
  checkQueue(queue: string): Promise<{ messageCount: number }>;
  deleteQueue(queue: string): Promise<unknown>;
  deleteExchange(exchange: string): Promise<unknown>;
  close(): Promise<void>;
  publish(
    exchange: string,
    routingKey: string,
    content: Buffer,
    options: { persistent: boolean; mandatory: boolean; messageId: string; contentType: string },
  ): boolean;
  waitForConfirms(): Promise<void>;
  once(event: 'return' | 'drain', listener: (...args: unknown[]) => void): void;
  removeListener(event: 'return' | 'drain', listener: (...args: unknown[]) => void): void;
}

interface BrokerConnection {
  createChannel(): Promise<BrokerChannel>;
  createConfirmChannel(): Promise<BrokerChannel>;
  close(): Promise<void>;
}

const amqpUrl = process.env['WORKER_IT_AMQP_URL'];
const skip = !isPresent(amqpUrl) || amqpUrl.length === 0;

let release: (() => Promise<void>) | undefined;

after(async () => {
  if (!isPresent(release))
    return;
  await release();
});

function quietLogger(): WorkerLogger {
  return {
    debug() {},
    info() {},
    warn() {},
    error() {},
  };
}

async function connectAmqp(url: string): Promise<BrokerConnection> {
  const specifier: string = 'amqplib';
  const imported = (await import(specifier)) as {
    connect(target: string): Promise<BrokerConnection>;
  };
  return imported.connect(url);
}

async function ignore(run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch {
    // Cleanup deletes objects that a failed setup may not have created.
  }
}

async function deleteTopology(
  connection: BrokerConnection,
  names: WorkerTopologyNames,
): Promise<void> {
  const channel = await connection.createChannel();
  await ignore(() => channel.deleteQueue(names.routeQueue(ROUTE)));
  await ignore(() => channel.deleteQueue(names.resultQueue));
  await ignore(() => channel.deleteQueue(names.deadQueue));
  await ignore(() => channel.deleteExchange(names.commandExchange));
  await ignore(() => channel.deleteExchange(names.resultExchange));
  await ignore(() => channel.deleteExchange(names.deadExchange));
  await channel.close();
}

async function takeResult(channel: BrokerChannel, queue: string): Promise<Buffer> {
  const deadline = Date.now() + RESULT_WAIT_MS;
  while (Date.now() < deadline) {
    const message = await channel.get(queue, { noAck: false });
    if (message !== false) {
      channel.ack(message);
      return message.content;
    }
    await sleep(100);
  }
  throw new Error(`no result on ${queue} within ${RESULT_WAIT_MS}ms`);
}

const echoHandler: KindHandler<WorkerKind> = {
  kind: 'describe',
  needsWorkspace: false,
  handle() {
    return Promise.resolve({
      output: { description: 'echo' },
      degradations: [],
      harnessRevision: 'it',
    });
  },
};

test('one command yields one result and an empty route queue', { skip }, async () => {
  if (!isPresent(amqpUrl) || amqpUrl.length === 0)
    return;

  const connection = await connectAmqp(amqpUrl);
  const prefix = `it${Date.now()}`;
  const names = workerTopologyNames(prefix);
  release = async () => {
    try {
      await deleteTopology(connection, names);
    } finally {
      await connection.close();
    }
  };

  const setup = await connection.createChannel();
  await assertWorkerTopology(setup, names, [ROUTE]);
  await setup.close();

  const now = new Date();
  const command = {
    ...sampleDescribeCommand(),
    route: ROUTE,
    issuedAt: now.toISOString(),
    deadlineAt: new Date(now.getTime() + 60_000).toISOString(),
  };
  const publisher = await connection.createConfirmChannel();
  const status = await publishConfirmed(publisher, {
    exchange: names.commandExchange,
    routingKey: ROUTE,
    body: encodeCommand(command),
    messageId: command.commandId,
  });
  assert.equal(status, 'confirmed');
  await publisher.close();

  const source = new RabbitCommandSource({
    channel: await connection.createChannel(),
    queue: names.routeQueue(ROUTE),
  });
  const sink = new RabbitResultSink({ channel: await connection.createConfirmChannel(), names });
  const reader = await connection.createChannel();
  const controller = new AbortController();
  const logger = quietLogger();
  const clock = { now: () => new Date() };
  const workerId = 'it-1';
  const loop = runWorkerLoop({
    source,
    sink,
    concurrency: 1,
    signal: controller.signal,
    logger,
    clock,
    workerId,
    execute: (delivered) =>
      executeCommand(delivered, {
        registry: createRegistry([echoHandler]),
        workspaces: disabledWorkspaces,
        llm: disabledLlm,
        harness: new FakeHarnessCatalog(),
        clock,
        logger,
        workerId,
        allowedModels: [],
      }),
  });

  let body: Buffer;
  try {
    body = await takeResult(reader, names.resultQueue);
  } finally {
    controller.abort();
    await loop;
  }

  const result = decodeResult(body);
  assert.equal(result.commandId, command.commandId);
  const failed = result.outcome.status === 'failed'
    ? result.outcome.failure.message
    : '';
  assert.equal(result.outcome.status, 'succeeded', failed);
  assert.equal(result.kind, 'describe');
  if (result.kind !== 'describe' || result.outcome.status !== 'succeeded')
    return;
  assert.equal(result.outcome.output.description, 'echo');

  const routeQueue = await reader.checkQueue(names.routeQueue(ROUTE));
  const resultQueue = await reader.checkQueue(names.resultQueue);
  assert.equal(routeQueue.messageCount, 0);
  assert.equal(resultQueue.messageCount, 0);

  await source.close();
  await sink.close();
  await reader.close();
});
