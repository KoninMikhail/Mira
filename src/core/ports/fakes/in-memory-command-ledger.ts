import type { WorkerCommand, WorkerFailure } from '../../../contracts/worker/index.ts';
import { isPresent } from '../../../shared/lib/guards/index.ts';
import type { CommandLedger, CommandMeta, CommandRecord } from '../commands/index.ts';

function clone<T>(value: T): T {
  return structuredClone(value);
}

function isSameDispatchedAttempt(
  record: CommandRecord | undefined,
  attempt: number,
): record is CommandRecord {
  return isPresent(record) && record.status === 'dispatched' && record.attempt === attempt;
}

function isDue(record: CommandRecord, now: Date): boolean {
  if (record.status !== 'retry-wait')
    return false;
  if (!isPresent(record.dueAt))
    return false;
  return Date.parse(record.dueAt) <= now.getTime();
}

function dueMillis(record: CommandRecord): number {
  if (!isPresent(record.dueAt))
    return Number.POSITIVE_INFINITY;
  return Date.parse(record.dueAt);
}

function isActive(record: CommandRecord): boolean {
  return record.status === 'dispatched' || record.status === 'retry-wait';
}

function isOverdue(record: CommandRecord, now: Date, graceMs: number): boolean {
  if (record.status !== 'dispatched')
    return false;
  return Date.parse(record.deadlineAt) + graceMs < now.getTime();
}

/**
 * In-memory {@link CommandLedger}. Core tests use it; production uses Postgres.
 * Check-and-set is synchronous inside the async method so one process has no interleaving.
 * Every stored value and every returned record is a {@link structuredClone}.
 */
export class InMemoryCommandLedger implements CommandLedger {
  readonly #records = new Map<string, CommandRecord>();

  async insert(
    command: WorkerCommand,
    meta: CommandMeta,
    now: Date,
  ): Promise<'inserted' | 'exists'> {
    if (this.#records.has(command.commandId))
      return 'exists';

    const iso = now.toISOString();
    this.#records.set(command.commandId, {
      commandId: command.commandId,
      kind: command.kind,
      projectId: command.target.projectId,
      mrIid: command.target.mrIid,
      headSha: command.target.headSha,
      attempt: command.attempt,
      status: 'dispatched',
      command: clone(command),
      meta: clone(meta),
      deadlineAt: command.deadlineAt,
      createdAt: iso,
      updatedAt: iso,
    });
    return 'inserted';
  }

  async get(commandId: string): Promise<CommandRecord | undefined> {
    const record = this.#records.get(commandId);
    if (!isPresent(record))
      return undefined;
    return clone(record);
  }

  async finish(
    commandId: string,
    attempt: number,
    status: 'succeeded' | 'failed' | 'stale' | 'expired',
    failure: WorkerFailure | undefined,
    now: Date,
  ): Promise<boolean> {
    const record = this.#records.get(commandId);
    if (!isSameDispatchedAttempt(record, attempt))
      return false;

    record.status = status;
    if (isPresent(failure))
      record.lastFailure = clone(failure);
    record.updatedAt = now.toISOString();
    return true;
  }

  async scheduleRetry(
    commandId: string,
    attempt: number,
    dueAt: Date,
    failure: WorkerFailure,
    now: Date,
  ): Promise<boolean> {
    const record = this.#records.get(commandId);
    if (!isSameDispatchedAttempt(record, attempt))
      return false;

    record.status = 'retry-wait';
    record.dueAt = dueAt.toISOString();
    record.lastFailure = clone(failure);
    record.updatedAt = now.toISOString();
    return true;
  }

  async claimDue(
    now: Date,
    limit: number,
    rebuild: (record: CommandRecord) => WorkerCommand,
  ): Promise<CommandRecord[]> {
    const due = [...this.#records.values()]
      .filter((record) => isDue(record, now))
      .sort((left, right) => dueMillis(left) - dueMillis(right))
      .slice(0, limit);
    const updated: CommandRecord[] = [];

    for (const record of due) {
      const rebuilt = rebuild(clone(record));
      record.status = 'dispatched';
      record.attempt = rebuilt.attempt;
      record.command = clone(rebuilt);
      record.deadlineAt = rebuilt.deadlineAt;
      delete record.dueAt;
      record.updatedAt = now.toISOString();
      updated.push(clone(record));
    }

    return updated;
  }

  async overdue(now: Date, graceMs: number, limit: number): Promise<CommandRecord[]> {
    return [...this.#records.values()]
      .filter((record) => isOverdue(record, now, graceMs))
      .sort((left, right) => Date.parse(left.deadlineAt) - Date.parse(right.deadlineAt))
      .slice(0, limit)
      .map((record) => clone(record));
  }

  async listActive(projectId: string, mrIid: number, limit: number): Promise<CommandRecord[]> {
    return [...this.#records.values()]
      .filter((record) => record.projectId === projectId && record.mrIid === mrIid)
      .filter((record) => isActive(record))
      .sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt))
      .slice(0, limit)
      .map((record) => clone(record));
  }
}
