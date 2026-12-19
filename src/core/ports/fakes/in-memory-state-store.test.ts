import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { ReviewResult } from '../../../contracts/worker/index.ts';
import type { ReviewKey } from '../state/index.ts';
import { InMemoryStateStore } from './in-memory-state-store.ts';

function makeReviewKey(headSha: string, overrides: Partial<ReviewKey> = {}): ReviewKey {
  return {
    projectId: 'group/app',
    mrIid: 7,
    headSha,
    promptVersion: 'review.v1',
    partitionVersion: 'single.v1',
    ...overrides,
  };
}

const sampleResult: ReviewResult = {
  verdict: 'ok',
  summary: 'looks good',
  findings: [],
};

void test('InMemoryStateStore: seen flips only after record, per full key', async () => {
  const store = new InMemoryStateStore();
  const key = makeReviewKey('sha-a');

  assert.equal(await store.seen(key), false);
  await store.record(key, sampleResult);
  assert.equal(await store.seen(key), true);

  // A different SHA is independent.
  assert.equal(await store.seen(makeReviewKey('sha-b')), false);
  // Same SHA but a newer prompt version must re-trigger (not seen).
  assert.equal(await store.seen(makeReviewKey('sha-a', { promptVersion: 'review.v2' })), false);
});
