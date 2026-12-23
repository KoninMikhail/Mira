/**
 * Postgres {@link CommandLedger}. State changes are conditional updates, so two
 * finish calls cannot both win.
 */
import type { WorkerCommand, WorkerFailure, WorkerKind } from '../../../contracts/worker/index.ts';
import type {
  CommandLedger,
  CommandMeta,
  CommandRecord,
  CommandStatus,
} from '../../../core/ports/index.ts';
import { isPresent } from '../../../shared/lib/guards/index.ts';
import { migratePostgres } from './schema.ts';
import type { PgPoolLike } from './types.ts';

interface CommandRow {
  command_id: string;
  kind: string;
  project_id: string;
  mr_iid: number;
  head_sha: string;
  attempt: number;
  status: string;
  command: WorkerCommand | string;
  meta: CommandMeta | string;
  deadline_at: Date | string;
  due_at: Date | string | null;
  last_failure: WorkerFailure | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function readJson<T>(value: T | string): T {
  if (typeof value === 'string')
    return JSON.parse(value) as T;
  return value;
}

function isoTimestamp(value: Date | string): string {
  return new Date(value).toISOString();
}

function isWorkerKind(value: string): value is WorkerKind {
  return value === 'review' || value === 'describe' || value === 'reply';
}

function workerKind(value: string): WorkerKind {
  if (isWorkerKind(value))
    return value;
  throw new Error(`worker_command.kind is not a worker kind: ${value}`);
}

function isCommandStatus(value: string): value is CommandStatus {
  return (
    value === 'dispatched'
    || value === 'retry-wait'
    || value === 'succeeded'
    || value === 'failed'
    || value === 'stale'
    || value === 'expired'
  );
}

function commandStatus(value: string): CommandStatus {
  if (isCommandStatus(value))
    return value;
  throw new Error(`worker_command.status is not a command status: ${value}`);
}

function toRecord(row: CommandRow): CommandRecord {
  const record: CommandRecord = {
    commandId: row.command_id,
    kind: workerKind(row.kind),
    projectId: row.project_id,
    mrIid: row.mr_iid,
    headSha: row.head_sha,
    attempt: row.attempt,
    status: commandStatus(row.status),
    command: structuredClone(readJson(row.command)),
    meta: structuredClone(readJson(row.meta)),
    deadlineAt: isoTimestamp(row.deadline_at),
    createdAt: isoTimestamp(row.created_at),
    updatedAt: isoTimestamp(row.updated_at),
  };

  if (row.due_at !== null)
    record.dueAt = isoTimestamp(row.due_at);
  if (row.last_failure !== null)
    record.lastFailure = structuredClone(readJson(row.last_failure));
  return record;
}

export class PostgresCommandLedger implements CommandLedger {
  readonly #pool: PgPoolLike;
  #migration: Promise<void> | undefined;

  constructor(options: { pool: PgPoolLike }) {
    this.#pool = options.pool;
  }

  async insert(
    command: WorkerCommand,
    meta: CommandMeta,
    now: Date,
  ): Promise<'inserted' | 'exists'> {
    await this.#ready();
    const result = await this.#pool.query(
      `INSERT INTO worker_command (
         command_id, kind, project_id, mr_iid, head_sha, attempt, status,
         command, meta, deadline_at, created_at, updated_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6, 'dispatched',
         $7::jsonb, $8::jsonb, $9::timestamptz, $10::timestamptz, $10::timestamptz
       )
       ON CONFLICT (command_id) DO NOTHING RETURNING command_id`,
      [
        command.commandId,
        command.kind,
        command.target.projectId,
        command.target.mrIid,
        command.target.headSha,
        command.attempt,
        JSON.stringify(command),
        JSON.stringify(meta),
        command.deadlineAt,
        now.toISOString(),
      ],
    );
    if (result.rows.length > 0)
      return 'inserted';
    return 'exists';
  }

  async get(commandId: string): Promise<CommandRecord | undefined> {
    await this.#ready();
    const result = await this.#pool.query<CommandRow>(
      'SELECT * FROM worker_command WHERE command_id = $1',
      [commandId],
    );
    const row = result.rows[0];
    if (!isPresent(row))
      return undefined;
    return toRecord(row);
  }

  async finish(
    commandId: string,
    attempt: number,
    status: 'succeeded' | 'failed' | 'stale' | 'expired',
    failure: WorkerFailure | undefined,
    now: Date,
  ): Promise<boolean> {
    await this.#ready();
    const result = await this.#pool.query(
      `UPDATE worker_command
       SET status = $3, last_failure = COALESCE($4::jsonb, last_failure), updated_at = $5::timestamptz
       WHERE command_id = $1 AND status = 'dispatched' AND attempt = $2
       RETURNING command_id`,
      [
        commandId,
        attempt,
        status,
        isPresent(failure)
          ? JSON.stringify(failure)
          : null,
        now.toISOString(),
      ],
    );
    return result.rows.length > 0;
  }

  async scheduleRetry(
    commandId: string,
    attempt: number,
    dueAt: Date,
    failure: WorkerFailure,
    now: Date,
  ): Promise<boolean> {
    await this.#ready();
    const result = await this.#pool.query(
      `UPDATE worker_command
       SET status = 'retry-wait', due_at = $3::timestamptz, last_failure = $4::jsonb,
           updated_at = $5::timestamptz
       WHERE command_id = $1 AND status = 'dispatched' AND attempt = $2
       RETURNING command_id`,
      [commandId, attempt, dueAt.toISOString(), JSON.stringify(failure), now.toISOString()],
    );
    return result.rows.length > 0;
  }

  async claimDue(
    now: Date,
    limit: number,
    rebuild: (record: CommandRecord) => WorkerCommand,
  ): Promise<CommandRecord[]> {
    await this.#ready();
    const selected = await this.#pool.query<CommandRow>(
      `SELECT * FROM worker_command
       WHERE status = 'retry-wait' AND due_at <= $1::timestamptz
       ORDER BY due_at
       LIMIT $2`,
      [now.toISOString(), limit],
    );
    const updated: CommandRecord[] = [];

    for (const row of selected.rows) {
      const current = toRecord(row);
      const rebuilt = rebuild(current);
      const written = await this.#pool.query<CommandRow>(
        `UPDATE worker_command
         SET status = 'dispatched', attempt = $3, command = $4::jsonb,
             deadline_at = $5::timestamptz, due_at = NULL, updated_at = $6::timestamptz
         WHERE command_id = $1 AND status = 'retry-wait' AND attempt = $2
         RETURNING *`,
        [
          current.commandId,
          current.attempt,
          rebuilt.attempt,
          JSON.stringify(rebuilt),
          rebuilt.deadlineAt,
          now.toISOString(),
        ],
      );
      const next = written.rows[0];
      if (isPresent(next))
        updated.push(toRecord(next));
    }

    return updated;
  }

  async overdue(now: Date, graceMs: number, limit: number): Promise<CommandRecord[]> {
    await this.#ready();
    const result = await this.#pool.query<CommandRow>(
      `SELECT * FROM worker_command
       WHERE status = 'dispatched' AND deadline_at < $1::timestamptz
       ORDER BY deadline_at
       LIMIT $2`,
      [new Date(now.getTime() - graceMs).toISOString(), limit],
    );
    return result.rows.map((row) => toRecord(row));
  }

  async listActive(projectId: string, mrIid: number, limit: number): Promise<CommandRecord[]> {
    await this.#ready();
    const result = await this.#pool.query<CommandRow>(
      `SELECT * FROM worker_command
       WHERE project_id = $1 AND mr_iid = $2 AND status IN ('dispatched', 'retry-wait')
       ORDER BY created_at
       LIMIT $3`,
      [projectId, mrIid, limit],
    );
    return result.rows.map((row) => toRecord(row));
  }

  #ready(): Promise<void> {
    this.#migration ??= migratePostgres(this.#pool);
    return this.#migration;
  }
}
