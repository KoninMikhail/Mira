/**
 * Postgres dedup stores the same claim the queue uses in memory.
 * The in-memory key contains NUL separators; the column must not.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { DedupDb } from './dedup-db.ts';
import { PgPendingDedup } from './pg-pending-dedup.ts';

test('PgPendingDedup stores a NUL job key as Postgres text', async () => {
  const params: unknown[][] = [];
  const db: DedupDb = {
    query(_text: string, values?: readonly unknown[]): Promise<{ rowCount: number | null }> {
      if (values)
        params.push([...values]);
      return Promise.resolve({ rowCount: 1 });
    },
  };
  const dedup = await PgPendingDedup.open(db);
  const key = 'group/app\u00007\u0000abc';

  assert.equal(await dedup.claim(key), true);
  await dedup.release(key);

  const stored = params.filter((row) => row.length === 1).map((row) => row[0]);
  assert.equal(stored.length, 2);
  assert.equal(stored[0], stored[1]);
  assert.equal(stored[0], Buffer.from(key, 'utf8').toString('base64url'));
  assert.equal(String(stored[0]).includes('\0'), false);
});
