import type { WorkerCommand, WorkerFailure } from '../../../contracts/worker/index.ts';
import type { CommandMeta } from './command-meta.ts';
import type { CommandRecord } from './command-record.ts';

export interface CommandLedger {
  insert(command: WorkerCommand, meta: CommandMeta, now: Date): Promise<'inserted' | 'exists'>;
  get(commandId: string): Promise<CommandRecord | undefined>;
  /** Atomic: only from 'dispatched' with the same attempt. True when this call made the transition. */
  finish(
    commandId: string,
    attempt: number,
    status: 'succeeded' | 'failed' | 'stale' | 'expired',
    failure: WorkerFailure | undefined,
    now: Date,
  ): Promise<boolean>;
  /**
   * Atomic: only from 'dispatched' with the same attempt → 'retry-wait' (attempt unchanged, dueAt
   * set).
   */
  scheduleRetry(
    commandId: string,
    attempt: number,
    dueAt: Date,
    failure: WorkerFailure,
    now: Date,
  ): Promise<boolean>;
  /**
   * Rows in 'retry-wait' with dueAt <= now, max `limit`, each moved atomically to 'dispatched'
   * with the rebuilt command (attempt+1). Returns the updated rows.
   */
  claimDue(
    now: Date,
    limit: number,
    rebuild: (record: CommandRecord) => WorkerCommand,
  ): Promise<CommandRecord[]>;
  /** Rows in 'dispatched' whose deadlineAt + graceMs < now, max `limit`. Read-only. */
  overdue(now: Date, graceMs: number, limit: number): Promise<CommandRecord[]>;
  /** Rows of one MR in 'dispatched' or 'retry-wait', oldest first, max `limit`. Read-only. */
  listActive(projectId: string, mrIid: number, limit: number): Promise<CommandRecord[]>;
}
