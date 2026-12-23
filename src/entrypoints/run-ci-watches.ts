import { setTimeout } from 'node:timers/promises';

import { checkCiWatch } from '../core/orchestrator/index.ts';

export async function runCiWatches(
  deps: Parameters<typeof checkCiWatch>[0],
  signal: AbortSignal,
): Promise<void> {
  while (!signal.aborted) {
    try {
      const claim = await deps.watches.claim();
      if (claim) {
        await checkCiWatch(deps, claim);
        continue;
      }
    } catch (error) {
      // The lease expires on failures, including a crash between claim and finish.
      deps.logger.error('ci.watch.failed', { error: String(error) });
    }
    try {
      await setTimeout(2000, undefined, { signal });
    } catch (error) {
      if (!signal.aborted)
        throw error;
    }
  }
}
