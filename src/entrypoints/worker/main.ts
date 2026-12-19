/** Worker process: Rabbit transport, providers, the delivery loop, and an optional health port. */
import { secretFromEnv } from '../../adapters/llm/secret.ts';
import {
  RabbitCommandSource,
  RabbitResultSink,
  assertWorkerTopology,
  workerTopologyNames,
  type ExchangeConfirmChannel,
  type GetChannel,
  type TopologyChannel,
} from '../../adapters/queue/rabbit/index.ts';
import { connectMcpServers } from '../../adapters/tools/mcp/index.ts';
import { loadWorkerConfig } from '../../config/worker.ts';
import { createLogger } from '../../observability/logger.ts';
import { isPresent } from '../../shared/lib/guards/index.ts';
import {
  createDescribeHandler,
  createReplyHandler,
  createReviewHandler,
} from '../../worker/handlers/index.ts';
import { assertHarnessFitsEngine } from '../../worker/harness/index.ts';
import { createRegistry, executeCommand, runWorkerLoop } from '../../worker/runtime/index.ts';
import { scrubProcessEnv } from './child-env.ts';
import { createHarnessCatalog } from './create-harness-catalog.ts';
import { createLlmRunner } from './create-llm-runner.ts';
import { createWorkspaceProvider } from './create-workspace-provider.ts';
import { startHealthServer } from './health.ts';
import { openPackTools } from './pack-tools.ts';

interface AmqpChannel extends TopologyChannel, GetChannel {}

interface AmqpConfirmChannel extends ExchangeConfirmChannel {
  close(): Promise<void>;
}

interface AmqpConnection {
  createChannel(): Promise<AmqpChannel>;
  createConfirmChannel(): Promise<AmqpConfirmChannel>;
  on(event: 'close', listener: () => void): void;
  on(event: 'error', listener: (error: unknown) => void): void;
  close(): Promise<void>;
}

interface AmqpModule {
  connect(url: string): Promise<AmqpConnection>;
}

async function importAmqp(): Promise<AmqpModule> {
  const specifier: string = 'amqplib';
  return (await import(specifier)) as AmqpModule;
}

async function main(): Promise<void> {
  const env: NodeJS.ProcessEnv = { ...process.env };
  const config = loadWorkerConfig(env);
  const logger = createLogger({
    base: { role: 'worker', workerId: config.workerId, route: config.route },
  });
  const llm = createLlmRunner(config, env);
  const workspaces = createWorkspaceProvider(config, env);
  const harness = await createHarnessCatalog(config);
  assertHarnessFitsEngine(harness, llm);
  const packTools = await openPackTools(harness, llm.name, {
    lookup: (name) => secretFromEnv(name, env).read(),
    connect: connectMcpServers,
    logger,
  });
  logger.info('harness.loaded', {
    dir: config.harnessDir,
    default: harness.defaultPack,
    packs: harness.packs().map((pack) => pack.revision),
    models: Object.fromEntries(
      config.allowedModels.map((model) => [model, harness.forModel(model).name]),
    ),
    engine: llm.name,
  });
  const swept = await workspaces.sweep();
  logger.info('workspace.swept', { count: swept });
  const amqp = await importAmqp();
  const connection = await amqp.connect(config.rabbitUrl);
  const names = workerTopologyNames(config.prefix);
  const setup = await connection.createChannel();
  await assertWorkerTopology(setup, names, [config.route]);
  await setup.close();
  const source = new RabbitCommandSource({
    channel: await connection.createChannel(),
    queue: names.routeQueue(config.route),
  });
  const sink = new RabbitResultSink({ channel: await connection.createConfirmChannel(), names });
  const controller = new AbortController();
  let healthy = true;
  connection.on('close', () => {
    healthy = false;
    logger.error('rabbit.connection_lost');
    process.exitCode = 1;
    controller.abort();
  });
  connection.on('error', (error) => {
    logger.error('rabbit.connection_error', { error: String(error) });
  });
  process.once('SIGTERM', () => {
    controller.abort();
  });
  process.once('SIGINT', () => {
    controller.abort();
  });
  const health = isPresent(config.healthPort)
    ? await startHealthServer({ port: config.healthPort, isHealthy: () => healthy })
    : undefined;
  const registry = createRegistry([
    createReviewHandler(),
    createDescribeHandler(),
    createReplyHandler(),
  ]);
  const clock = { now: () => new Date() };
  logger.info('worker.started', {
    route: config.route,
    concurrency: config.concurrency,
    kinds: ['review', 'describe', 'reply'],
  });
  const removed = scrubProcessEnv(process.env);
  logger.info('worker.env_scrubbed', { removed });
  await runWorkerLoop({
    source,
    sink,
    concurrency: config.concurrency,
    signal: controller.signal,
    logger,
    clock,
    workerId: config.workerId,
    execute: (command) =>
      executeCommand(command, {
        registry,
        workspaces,
        llm,
        harness,
        tools: packTools.byPack,
        clock,
        logger,
        workerId: config.workerId,
        allowedModels: config.allowedModels,
      }),
  });
  logger.info('worker.stopping');
  await llm.close?.();
  await packTools.close();
  await source.close();
  await sink.close();
  await health?.close();
  if (healthy)
    await connection.close();
  logger.info('worker.stopped');
}

await main().catch((error: unknown) => {
  const logger = createLogger({ base: { role: 'worker' } });
  logger.error('worker.fatal', { error: String(error) });
  process.exitCode = 1;
});
