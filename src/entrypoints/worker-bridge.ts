/**
 * Opens the core side of the worker bridge: topology, command bus, result
 * source, ledger, and dispatcher.
 */
import { readFileSync } from 'node:fs';

import type {
  ExchangeConfirmChannel,
  GetChannel,
  TopologyChannel,
} from '../adapters/queue/rabbit/index.ts';
import {
  assertWorkerTopology,
  RabbitCommandPublisher,
  RabbitResultSource,
  workerTopologyNames,
} from '../adapters/queue/rabbit/index.ts';
import type { PgPoolLike } from '../adapters/store/postgres/index.ts';
import { PostgresCommandLedger } from '../adapters/store/postgres/index.ts';
import type { ExecutionSettings } from '../config/execution.ts';
import { parseRouteCatalogYaml } from '../config/route-catalog.ts';
import {
  createDispatcher,
  createRouteSelector,
  DEFAULT_DEADLINE_MS,
  DEFAULT_MAX_FINDINGS,
  type CommandDispatcher,
  type CoreLogger,
  type RouteSelector,
} from '../core/dispatch/index.ts';
import type { Clock, CommandLedger, VcsReader } from '../core/ports/index.ts';
import { isPresent } from '../shared/lib/guards/index.ts';

export interface WorkerBridge {
  dispatcher: CommandDispatcher;
  ledger: CommandLedger;
  bus: RabbitCommandPublisher;
  results: RabbitResultSource;
  selectRoute: RouteSelector;
  close(): Promise<void>;
}

export interface WorkerBridgeOptions {
  settings: ExecutionSettings;
  rabbitUrl: string;
  /** `MIRA_QUEUE_PREFIX`, or `mira` when that variable is unset. */
  prefix: string;
  pool: PgPoolLike;
  reader: VcsReader;
  gitlabBaseUrl: string;
  /** `MIRA_POLICY_CONFIG`. Absent when the variable is unset. */
  policyConfigPath: string | undefined;
  clock: Clock;
  logger: CoreLogger;
}

interface WorkerBusConnection {
  createChannel(): Promise<TopologyChannel & GetChannel>;
  createConfirmChannel(): Promise<ExchangeConfirmChannel & { close(): Promise<void> }>;
  on(event: 'error' | 'close', listener: (error: unknown) => void): void;
  close(): Promise<void>;
}

/** Non-Error values stay the fixed string. Shared `errorMessage` stringifies them. */
function unknownErrorMessage(error: unknown): string {
  if (error instanceof Error)
    return error.message;
  return 'unknown error';
}

async function closeQuietly(
  logger: CoreLogger,
  part: string,
  close: () => Promise<void>,
): Promise<void> {
  try {
    await close();
  } catch (error) {
    logger.error('worker_bridge.close_failed', { part, message: unknownErrorMessage(error) });
  }
}

export async function openWorkerBridge(options: WorkerBridgeOptions): Promise<WorkerBridge> {
  const document = isPresent(options.policyConfigPath)
    ? parseRouteCatalogYaml(readFileSync(options.policyConfigPath, 'utf8'))
    : undefined;
  const catalogNames = isPresent(document)
    ? document.catalog.routes.map((route) => route.name)
    : [];
  const routes = [...new Set([options.settings.defaultRoute, ...catalogNames])];
  const specifier: string = 'amqplib';
  const mod = (await import(specifier)) as {
    connect: (connection: string) => Promise<WorkerBusConnection>;
  };
  const connection = await mod.connect(options.rabbitUrl);
  const names = workerTopologyNames(options.prefix);
  const setup = await connection.createChannel();
  try {
    await assertWorkerTopology(setup, names, routes);
  } finally {
    await setup.close();
  }

  const bus = new RabbitCommandPublisher({
    channel: await connection.createConfirmChannel(),
    names,
  });
  const results = new RabbitResultSource({
    channel: await connection.createChannel(),
    queue: names.resultQueue,
  });
  const ledger = new PostgresCommandLedger({ pool: options.pool });
  const selectRoute = createRouteSelector({
    document,
    defaultRoute: options.settings.defaultRoute,
    defaultModel: options.settings.defaultModel,
  });
  const dispatcher = createDispatcher({
    reader: options.reader,
    ledger,
    bus,
    clock: options.clock,
    selectRoute,
    httpUrlFor: (projectPath) => `${options.gitlabBaseUrl.replace(/\/+$/, '')}/${projectPath}.git`,
    deadlineMs: DEFAULT_DEADLINE_MS,
    maxFindings: DEFAULT_MAX_FINDINGS,
    logger: options.logger,
  });

  connection.on('error', (error) => {
    options.logger.error('rabbit.worker_bus_error', { message: unknownErrorMessage(error) });
  });
  connection.on('close', (error) => {
    options.logger.error('rabbit.worker_bus_closed', { message: unknownErrorMessage(error) });
  });
  options.logger.info('worker_bridge.open', { routes });

  return {
    dispatcher,
    ledger,
    bus,
    results,
    selectRoute,
    close: () => closeBridge(options.logger, results, bus, connection),
  };
}

async function closeBridge(
  logger: CoreLogger,
  results: RabbitResultSource,
  bus: RabbitCommandPublisher,
  connection: WorkerBusConnection,
): Promise<void> {
  await closeQuietly(logger, 'results', () => results.close());
  await closeQuietly(logger, 'bus', () => bus.close());
  await closeQuietly(logger, 'connection', () => connection.close());
}
