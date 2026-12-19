import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DEFAULT_DEADLINE_MS } from './constants.ts';

void test('DEFAULT_DEADLINE_MS matches the per-kind limits', () => {
  assert.deepEqual(DEFAULT_DEADLINE_MS, { review: 900_000, describe: 300_000, reply: 300_000 });
});
