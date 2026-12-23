/** Unit tests for the Postgres command ledger using a fake `PgPoolLike`. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { sampleReviewCommand } from '../../../contracts/worker/fixtures.ts';
import type { CommandRecord } from '../../../core/ports/index.ts';
import { PostgresCommandLedger } from './postgres-command-ledger.ts';
import type { PgPoolLike, PgQueryResult } from './types.ts';

const t0 = '2026-01-01T00:00:00.000Z';
const headSha = 'a'.repeat(40);
const storedCommand = { ...sampleReviewCommand(), commandId: 'r1' };

interface CapturedQuery {
  text: string;
  params: readonly unknown[] | undefined;
}

function isFinishUpdate(text: string): boolean {
  return text.includes('UPDATE') && text.includes('RETURNING command_id');
}

function createScriptedPool(rowsFor: (text: string) => unknown[]): {
  pool: PgPoolLike;
  queries: CapturedQuery[];
} {
  const queries: CapturedQuery[] = [];
  const pool: PgPoolLike = {
    async query<R = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[],
    ): Promise<PgQueryResult<R>> {
      queries.push({ text, params });
      return { rows: rowsFor(text) as R[] };
    },
  };
  return { pool, queries };
}

function commandRow(timestamps: {
  deadline_at: Date | string;
  due_at: Date | string;
  created_at: Date | string;
  updated_at: Date | string;
}): Record<string, unknown> {
  return {
    command_id: 'r1',
    kind: 'review',
    project_id: 'group/app',
    mr_iid: 42,
    head_sha: headSha,
    attempt: 1,
    status: 'retry-wait',
    command: storedCommand,
    meta: {},
    last_failure: null,
    shadow_inline: null,
    shadow_worker: null,
    ...timestamps,
  };
}

function mappedRecord(): CommandRecord {
  return {
    commandId: 'r1',
    kind: 'review',
    projectId: 'group/app',
    mrIid: 42,
    headSha,
    attempt: 1,
    status: 'retry-wait',
    command: storedCommand,
    meta: {},
    deadlineAt: '2026-01-01T00:15:00.000Z',
    dueAt: '2026-01-01T00:02:00.000Z',
    createdAt: t0,
    updatedAt: t0,
  };
}

void test('PostgresCommandLedger: migrates once, then selects', async () => {
  const { pool, queries } = createScriptedPool(() => []);
  const ledger = new PostgresCommandLedger({ pool });

  assert.equal(await ledger.get('missing'), undefined);
  assert.equal(await ledger.get('missing'), undefined);

  assert.match(queries[0]?.text ?? '', /CREATE TABLE IF NOT EXISTS mr_review/);
  assert.match(queries[1]?.text ?? '', /CREATE TABLE IF NOT EXISTS finding_record/);
  assert.match(queries[2]?.text ?? '', /CREATE TABLE IF NOT EXISTS mr_ignore/);
  assert.match(queries[3]?.text ?? '', /CREATE TABLE IF NOT EXISTS worker_command/);
  assert.match(queries[4]?.text ?? '', /CREATE INDEX IF NOT EXISTS worker_command_due/);
  assert.match(queries[5]?.text ?? '', /CREATE INDEX IF NOT EXISTS worker_command_deadline/);
  assert.match(queries[6]?.text ?? '', /CREATE TABLE IF NOT EXISTS mr_ci_watch/);
  assert.match(queries[7]?.text ?? '', /CREATE INDEX IF NOT EXISTS mr_ci_watch_due/);
  assert.match(queries[8]?.text ?? '', /DROP INDEX IF EXISTS typed_delivery_one_pending_auto/);
  assert.match(queries[9]?.text ?? '', /DROP TABLE IF EXISTS typed_delivery_request/);
  assert.match(queries[10]?.text ?? '', /CREATE TABLE IF NOT EXISTS chat_intent_example/);
  assert.match(queries[11]?.text ?? '', /CREATE TABLE IF NOT EXISTS chat_intent_turn/);
  assert.match(queries[12]?.text ?? '', /CREATE INDEX IF NOT EXISTS chat_intent_turn_expiry/);
  assert.match(queries[13]?.text ?? '', /SELECT \* FROM worker_command WHERE command_id = \$1/);
  assert.match(queries[14]?.text ?? '', /SELECT \* FROM worker_command WHERE command_id = \$1/);
  assert.equal(queries.filter((query) => query.text.includes('CREATE TABLE')).length, 7);
  assert.equal(queries.filter((query) => query.text.includes('CREATE INDEX')).length, 4);
});

void test('PostgresCommandLedger: maps Date columns and omits null optionals', async () => {
  const row = commandRow({
    deadline_at: new Date('2026-01-01T00:15:00.000Z'),
    due_at: new Date('2026-01-01T00:02:00.000Z'),
    created_at: new Date(t0),
    updated_at: new Date(t0),
  });
  const { pool } = createScriptedPool((text) =>
    text.includes('SELECT * FROM worker_command')
      ? [row]
      : [],
  );
  const ledger = new PostgresCommandLedger({ pool });

  assert.deepEqual(await ledger.get('r1'), mappedRecord());
});

void test('PostgresCommandLedger: maps string timestamps the same way', async () => {
  const row = commandRow({
    deadline_at: '2026-01-01T00:15:00.000Z',
    due_at: '2026-01-01T00:02:00.000Z',
    created_at: t0,
    updated_at: t0,
  });
  const { pool } = createScriptedPool((text) =>
    text.includes('SELECT * FROM worker_command')
      ? [row]
      : [],
  );
  const ledger = new PostgresCommandLedger({ pool });

  assert.deepEqual(await ledger.get('r1'), mappedRecord());
});

void test('PostgresCommandLedger: finish is conditional on dispatched attempt', async () => {
  const responses: unknown[][] = [[{ command_id: 'r1' }], []];
  const { pool, queries } = createScriptedPool((text) => {
    if (!isFinishUpdate(text))
      return [];
    return responses.shift() ?? [];
  });
  const ledger = new PostgresCommandLedger({ pool });
  const now = new Date(t0);

  assert.equal(await ledger.finish('r1', 1, 'succeeded', undefined, now), true);
  assert.equal(await ledger.finish('r1', 1, 'succeeded', undefined, now), false);

  const updates = queries.filter((query) => query.text.includes('UPDATE'));
  assert.equal(updates.length, 2);
  for (const update of updates) {
    assert.ok(
      update.text.includes("WHERE command_id = $1 AND status = 'dispatched' AND attempt = $2"),
    );
    assert.equal(update.params?.[3], null);
  }
});

void test('PostgresCommandLedger: insert reports exists or inserted from RETURNING', async () => {
  const responses: unknown[][] = [[], [{ command_id: 'r1' }]];
  const { pool, queries } = createScriptedPool((text) => {
    if (!text.includes('INSERT INTO worker_command'))
      return [];
    return responses.shift() ?? [];
  });
  const ledger = new PostgresCommandLedger({ pool });
  const command = storedCommand;

  assert.equal(await ledger.insert(command, {}, new Date(t0)), 'exists');
  assert.equal(await ledger.insert(command, {}, new Date(t0)), 'inserted');

  const inserts = queries.filter((query) => query.text.includes('INSERT INTO worker_command'));
  assert.equal(inserts.length, 2);
  for (const insert of inserts)
    assert.ok(insert.text.includes('ON CONFLICT (command_id) DO NOTHING RETURNING command_id'));
});

void test('PostgresCommandLedger: listActive filters by MR and in-flight status', async () => {
  const row = commandRow({
    deadline_at: new Date('2026-01-01T00:15:00.000Z'),
    due_at: new Date('2026-01-01T00:02:00.000Z'),
    created_at: new Date(t0),
    updated_at: new Date(t0),
  });
  const { pool, queries } = createScriptedPool((text) =>
    text.includes('SELECT * FROM worker_command')
      ? [row]
      : [],
  );
  const ledger = new PostgresCommandLedger({ pool });

  assert.deepEqual(await ledger.listActive('group/app', 42, 10), [mappedRecord()]);

  const select = queries.find((query) => query.text.includes('status IN'));
  assert.ok(select);
  assert.deepEqual(select.params, ['group/app', 42, 10]);
  assert.match(select.text, /project_id = \$1 AND mr_iid = \$2/);
});

void test('PostgresCommandLedger: drops an old jsonb column from the mapped record', async () => {
  const row = commandRow({
    deadline_at: new Date('2026-01-01T00:15:00.000Z'),
    due_at: new Date('2026-01-01T00:02:00.000Z'),
    created_at: new Date(t0),
    updated_at: new Date(t0),
  });
  row['shadow_inline'] = { verdict: 'ok', fingerprints: [] };
  const { pool } = createScriptedPool((text) =>
    text.includes('SELECT * FROM worker_command')
      ? [row]
      : [],
  );
  const ledger = new PostgresCommandLedger({ pool });

  assert.deepEqual(await ledger.get('r1'), mappedRecord());
});
