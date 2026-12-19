import assert from 'node:assert/strict';
import { test } from 'node:test';

import { FakeIgnoreStore } from './fake-ignore-store.ts';

void test('FakeIgnoreStore: records and returns ignored fingerprints', async () => {
  const store = new FakeIgnoreStore();
  await store.ignore('group/app', 7, 'fp-1');
  await store.ignore('group/app', 7, 'fp-1');
  await store.ignore('group/app', 7, 'fp-2');

  const ignored = await store.ignored('group/app', 7);
  assert.deepEqual([...ignored].sort(), ['fp-1', 'fp-2']);
  assert.equal((await store.ignored('group/app', 8)).size, 0);
});
