/** Unit tests for the idempotent Postgres schema migration. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { migratePostgres } from './schema.ts';
import type { PgPoolLike, PgQueryResult } from './types.ts';

interface CapturedQuery {
  text: string;
  params: readonly unknown[] | undefined;
}

function createFakePool(): { pool: PgPoolLike; queries: CapturedQuery[] } {
  const queries: CapturedQuery[] = [];
  const pool: PgPoolLike = {
    async query<R = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[],
    ): Promise<PgQueryResult<R>> {
      queries.push({ text, params });
      return { rows: [] };
    },
  };
  return { pool, queries };
}

void test('migratePostgres drops the retired typed delivery table after worker_command', async () => {
  const { pool, queries } = createFakePool();

  await migratePostgres(pool);

  const workerTable = queries.findIndex((query) =>
    query.text.includes('CREATE TABLE IF NOT EXISTS worker_command'),
  );
  const dropIndex = queries.findIndex((query) =>
    query.text.includes('DROP INDEX IF EXISTS typed_delivery_one_pending_auto'),
  );
  const dropTable = queries.findIndex((query) =>
    query.text.includes('DROP TABLE IF EXISTS typed_delivery_request'),
  );

  assert.ok(workerTable >= 0);
  assert.ok(dropIndex > workerTable);
  assert.ok(dropTable > dropIndex);
});
