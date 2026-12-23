/** The database, not a process-local cache, owns the single-use confirmation cursor. */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { IntentProposal } from '../../../core/ports/index.ts';
import { PostgresIntentMemory } from './postgres-intent-memory.ts';
import type { PgPoolLike } from './types.ts';

test('scope confirmation by participant, head and expiry; examples only by project and context', async () => {
  const queries: Array<{ sql: string; values: readonly unknown[] }> = [];
  const pool: PgPoolLike = {
    async query(sql, values = []) {
      queries.push({ sql, values });
      return { rows: [] };
    },
  };
  const store = new PostgresIntentMemory(pool);
  const now = new Date('2026-12-23T21:01:00Z');
  const turn = {
    projectId: 'group/app',
    mrIid: 42,
    discussionId: 'd1',
    author: 'Alice',
    noteId: 99,
    headSha: 'head',
  };
  const proposal: IntentProposal = {
    context: 'thread',
    intent: 'review',
    phrase: 'take another look',
    pending: true,
    ackNoteId: 100,
  };
  assert.equal(await store.advance(turn, now), 'duplicate');
  assert.equal(await store.propose(turn, proposal, now), false);
  await store.feedback(turn.projectId, proposal, false);
  await store.examples(turn.projectId, 'thread');
  const [advance, propose, feedback, examples] = queries;
  assert.ok(advance && propose && feedback && examples);
  assert.deepEqual(advance.values.slice(0, 3), ['group/app', 42, 'd1']);
  assert.match(String(advance.values[3]), /^[a-f0-9]{64}$/);
  assert.deepEqual(advance.values.slice(4), ['head', 99, now]);
  assert.match(advance.sql, /t\.expires_at > \$7/);
  assert.match(advance.sql, /t\.last_note < \$6/);
  assert.match(propose.sql, /head_sha=\$5 AND last_note=\$6 AND proposed_for IS NULL/);
  assert.deepEqual(feedback.values, ['group/app', 'thread', 'take another look', 'review', 0, 1]);
  assert.deepEqual(examples.values, ['group/app', 'thread']);
  assert.match(examples.sql, /WHERE project_id=\$1 AND context=\$2/);
});
