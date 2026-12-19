import { setTimeout } from 'node:timers/promises';

import { sweepOnce } from './sweep-once.ts';
import type { SweeperDeps } from './types.ts';
import { unknownErrorMessage } from './unknown-error-message.ts';

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

async function sleep(ms: number, signal: AbortSignal): Promise<void> {
  try {
    await setTimeout(ms, undefined, { signal });
  } catch (error) {
    if (isAbortError(error))
      return;
    throw error;
  }
}

export async function runCommandSweeper(
  deps: SweeperDeps & { intervalMs: number; signal: AbortSignal },
): Promise<void> {
  while (!deps.signal.aborted) {
    try {
      await sweepOnce(deps);
    } catch (error) {
      deps.logger.error('sweeper.failed', { message: unknownErrorMessage(error) });
    }
    await sleep(deps.intervalMs, deps.signal);
  }
}
