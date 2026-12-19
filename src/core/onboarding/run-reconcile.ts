/**
 * Runs hook reconcile on an interval until shutdown.
 * One pass's unexpected failure does not stop the loop.
 */
import { setTimeout } from 'node:timers/promises';

import { reconcileOnce } from './reconcile.ts';
import type { ReconcileDeps } from './types.ts';

/** Non-Error values stay the fixed string. Shared `errorMessage` stringifies them. */
function unknownErrorMessage(error: unknown): string {
  if (error instanceof Error)
    return error.message;
  return 'unknown error';
}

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

/** Run {@link reconcileOnce} now and then every `intervalMs` until `signal` aborts. */
export async function runHookReconciler(
  deps: ReconcileDeps & { intervalMs: number; signal: AbortSignal },
): Promise<void> {
  while (!deps.signal.aborted) {
    try {
      await reconcileOnce(deps);
    } catch (error) {
      deps.logger.error('hooks.reconcile.failed', { message: unknownErrorMessage(error) });
    }
    await sleep(deps.intervalMs, deps.signal);
  }
}
