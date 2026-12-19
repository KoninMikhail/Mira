/**
 * Republishes commands whose retry is due, and expires commands whose worker
 * never answered. One record's failure does not stop the rest of the batch.
 */
import { retryCommand } from '../dispatch/index.ts';
import type { SweeperDeps } from './types.ts';
import { unknownErrorMessage } from './unknown-error-message.ts';

export async function sweepOnce(
  deps: SweeperDeps,
): Promise<{ redispatched: number; expired: number }> {
  const now = deps.clock.now();
  const claimed = await deps.ledger.claimDue(now, deps.batch, (record) =>
    retryCommand(record.command, now, deps.deadlineMs[record.kind]),
  );
  let redispatched = 0;
  for (const record of claimed)
    try {
      const status = await deps.bus.publish(record.command);
      redispatched += 1;
      if (status !== 'confirmed')
        deps.logger.error('sweeper.publish_failed', { command_id: record.commandId, status });
    } catch (error) {
      deps.logger.error('sweeper.publish_failed', {
        command_id: record.commandId,
        message: unknownErrorMessage(error),
      });
    }

  const lost = await deps.ledger.overdue(now, deps.graceMs, deps.batch);
  let expired = 0;
  for (const record of lost)
    try {
      await deps.handler.expire(record);
      expired += 1;
    } catch (error) {
      deps.logger.error('sweeper.expire_failed', {
        command_id: record.commandId,
        message: unknownErrorMessage(error),
      });
    }
  return { redispatched, expired };
}
