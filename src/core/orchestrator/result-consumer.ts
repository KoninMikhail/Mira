/**
 * Reads worker results one at a time. A message that cannot be decoded is
 * acked and dropped. A handler failure is released so the broker can redeliver it.
 */
import { setTimeout } from 'node:timers/promises';

import { ContractError, decodeResult, type WorkerResult } from '../../contracts/worker/index.ts';
import { isPresent } from '../../shared/lib/guards/index.ts';
import type { CoreLogger } from '../dispatch/index.ts';
import type { ResultHandler } from './handle-result.ts';
import { unknownErrorMessage } from './unknown-error-message.ts';

export interface ResultDelivery {
  body: Buffer;
  ack(): Promise<void>;
  release(): Promise<void>;
}

export interface ResultSource {
  take(signal: AbortSignal): Promise<ResultDelivery | undefined>;
  close(): Promise<void>;
}

const DEFAULT_RELEASE_DELAY_MS = 1000;

export async function runResultConsumer(options: {
  source: ResultSource;
  handler: ResultHandler;
  signal: AbortSignal;
  logger: CoreLogger;
  releaseDelayMs?: number;
}): Promise<void> {
  const releaseDelayMs = options.releaseDelayMs ?? DEFAULT_RELEASE_DELAY_MS;
  while (!options.signal.aborted) {
    const delivery = await options.source.take(options.signal);
    if (!isPresent(delivery))
      return;

    let result: WorkerResult;
    try {
      result = decodeResult(delivery.body);
    } catch (error) {
      if (!(error instanceof ContractError))
        throw error;
      options.logger.error('result.malformed', { message: error.message });
      await delivery.ack();
      continue;
    }

    try {
      await options.handler.handle(result);
      await delivery.ack();
    } catch (error) {
      options.logger.error('result.handle_failed', { message: unknownErrorMessage(error) });
      await setTimeout(releaseDelayMs);
      await delivery.release();
    }
  }
}
