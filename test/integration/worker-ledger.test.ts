/**
 * CommandLedger contract on dev Postgres. Skipped unless WORKER_IT_PG_URL is set,
 * so `npm test` stays green. Each row deletes only this run's ids first: earlier
 * rows leave retry-wait and dispatched commands that would fill claimDue and overdue.
 */
import { after, before, test } from 'node:test';

import pg from 'pg';

import { runCommandLedgerContract } from '../../src/adapters/store/command-ledger-contract.ts';
import { PostgresCommandLedger } from '../../src/adapters/store/postgres/index.ts';
import type { PgPoolLike } from '../../src/adapters/store/postgres/postgres-store.ts';
import { migratePostgres } from '../../src/adapters/store/postgres/schema.ts';

function isPresent<T>(value: T | undefined): value is T {
  return value !== undefined;
}

const url = process.env['WORKER_IT_PG_URL'];

if (!isPresent(url) || url.length === 0)
  test('worker ledger on Postgres', { skip: 'WORKER_IT_PG_URL is not set' }, () => {});
else {
  const pool = new pg.Pool({ connectionString: url });
  const db: PgPoolLike & { end(): Promise<void> } = pool;
  const idPrefix = `it:${Date.now()}:`;

  before(async () => {
    await migratePostgres(db);
    await db.query(`DELETE FROM worker_command WHERE command_id LIKE 'it:%'`);
  });

  after(async () => {
    await db.query(`DELETE FROM worker_command WHERE command_id LIKE 'it:%'`);
    await db.end();
  });

  runCommandLedgerContract(
    'postgres',
    async () => {
      await db.query('DELETE FROM worker_command WHERE command_id LIKE $1', [`${idPrefix}%`]);
      return new PostgresCommandLedger({ pool: db });
    },
    { idPrefix },
  );
}
