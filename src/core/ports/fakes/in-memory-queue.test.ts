import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { ReviewJob } from '../../domain/index.ts';
import { InMemoryQueue } from './in-memory-queue.ts';

function makeJob(headSha: string, overrides: Partial<ReviewJob> = {}): ReviewJob {
  return {
    projectId: 'group/app',
    mrIid: 7,
    headSha,
    trigger: 'poll',
    enqueuedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

void test('InMemoryQueue: FIFO order and dedup by job key', async () => {
  const queue = new InMemoryQueue();

  assert.equal(await queue.enqueue(makeJob('sha-a')), true);
  assert.equal(await queue.enqueue(makeJob('sha-b')), true);
  // Same (project, mr, sha) as the first pending job → deduped.
  assert.equal(await queue.enqueue(makeJob('sha-a', { trigger: 'push' })), false);
  assert.equal(await queue.size(), 2);

  const first = await queue.dequeue();
  assert.equal(first?.headSha, 'sha-a');
  const second = await queue.dequeue();
  assert.equal(second?.headSha, 'sha-b');
  assert.equal(await queue.dequeue(), undefined);
});

void test('InMemoryQueue: a key can be re-enqueued after it is dequeued', async () => {
  const queue = new InMemoryQueue();

  await queue.enqueue(makeJob('sha-a'));
  await queue.dequeue();
  // No longer pending → accepted again.
  assert.equal(await queue.enqueue(makeJob('sha-a')), true);
  assert.equal(await queue.size(), 1);
});
