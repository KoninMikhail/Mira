/**
 * Pulls deliveries, runs one command each, and acknowledges a delivery only
 * after the result publish resolves.
 */
import { setTimeout as sleep } from 'node:timers/promises';

import {
  ContractError,
  decodeCommand,
  peekCommandHeader,
  type WorkerCommand,
  type WorkerResult,
} from '../../contracts/worker/index.ts';
import { isPresent } from '../../shared/lib/guards/index.ts';
import {
  ResultPublishError,
  type CommandDelivery,
  type CommandSource,
  type ResultSink,
  type WorkerClock,
  type WorkerLogger,
} from '../ports/index.ts';
import { invalidCommandResult } from './invalid-command-result.ts';

export interface WorkerLoopOptions {
  source: CommandSource;
  sink: ResultSink;
  execute: (command: WorkerCommand) => Promise<WorkerResult>;
  concurrency: number;
  signal: AbortSignal;
  logger: WorkerLogger;
  clock: WorkerClock;
  workerId: string;
  releaseDelayMs?: number;
}

export async function runWorkerLoop(options: WorkerLoopOptions): Promise<void> {
  const { source, sink, execute, concurrency, signal, logger, clock, workerId } = options;
  const releaseDelayMs = options.releaseDelayMs ?? 1000;
  const inFlight = new Set<Promise<void>>();

  const settle = async (delivery: CommandDelivery, result: WorkerResult): Promise<void> => {
    try {
      await sink.publish(result);
      await delivery.ack();
    } catch (error) {
      const status = error instanceof ResultPublishError
        ? error.status
        : 'unknown';
      logger.error('result.publish_failed', { commandId: result.commandId, status });
      await sleep(releaseDelayMs);
      await delivery.release();
    }
  };

  const processDelivery = async (delivery: CommandDelivery): Promise<void> => {
    logger.debug('command.received', { redelivered: delivery.redelivered });
    let command: WorkerCommand;
    try {
      command = decodeCommand(delivery.body);
    } catch (error) {
      if (!(error instanceof ContractError)) {
        logger.warn('command.rejected', { code: 'unknown' });
        await delivery.reject();
        return;
      }
      const header = peekCommandHeader(delivery.body);
      if (!isPresent(header)) {
        logger.warn('command.rejected', { code: error.code });
        await delivery.reject();
        return;
      }
      await settle(delivery, invalidCommandResult(header, error, workerId, clock.now()));
      return;
    }

    let result: WorkerResult;
    try {
      result = await execute(command);
    } catch (error) {
      logger.error('command.crashed', { error: String(error) });
      await sleep(releaseDelayMs);
      await delivery.release();
      return;
    }
    await settle(delivery, result);
  };

  while (!signal.aborted) {
    if (inFlight.size >= concurrency) {
      await Promise.race(inFlight);
      continue;
    }
    const delivery = await source.take(signal);
    if (!isPresent(delivery))
      break;
    const task = processDelivery(delivery);
    inFlight.add(task);
    void task.finally(() => {
      inFlight.delete(task);
    });
  }
  await Promise.allSettled(inFlight);
}
