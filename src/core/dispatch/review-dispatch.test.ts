import assert from 'node:assert/strict';
import { test } from 'node:test';

/** Review dispatch: one worker command. */
import type { CiContext } from '../../contracts/worker/index.ts';
import { dispatchHarness } from './dispatch-harness.ts';
import { createDispatcher } from './dispatcher.ts';
import { reviewCommandId } from './review-command-id.ts';
import { createReviewDispatch } from './review-dispatch.ts';
import { sampleDiffRefs } from './sample-diff-refs.ts';
import { samplePolicy } from './sample-policy.ts';
import { sampleReviewJob } from './sample-review-job.ts';
import { sampleReviewKey } from './sample-review-key.ts';

function reviewCase(ci?: CiContext) {
  const harness = dispatchHarness();
  const reviewDispatch = createReviewDispatch({ dispatcher: createDispatcher(harness.deps) });
  const input = {
    job: sampleReviewJob('push'),
    policy: samplePolicy(),
    reviewKey: sampleReviewKey(),
    ci,
  };
  const id = reviewCommandId(sampleReviewKey(), sampleReviewJob('push'));
  return { harness, reviewDispatch, input, id };
}

void test('dispatch publishes the review command and records the review key', async () => {
  const { harness, reviewDispatch, input, id } = reviewCase();

  assert.equal(await reviewDispatch(input), 'dispatched');
  assert.equal(harness.bus.published.length, 1);
  assert.equal(harness.bus.published[0]?.commandId, id);
  assert.deepEqual(harness.bus.published[0]?.payload, { trigger: 'push', mode: 'standard' });
  const row = await harness.ledger.get(id);
  assert.ok(row);
  assert.deepEqual(row.meta, { reviewKey: sampleReviewKey(), trigger: 'push' });
});

void test('an explicit full review keeps the requested mode', async () => {
  const { harness, reviewDispatch, input } = reviewCase();
  await reviewDispatch({ ...input, job: { ...input.job, trigger: 'chatops', full: true } });
  assert.deepEqual(harness.bus.published[0]?.payload, { trigger: 'chatops', mode: 'full' });
});

void test('dispatch attaches CI evidence when the pipeline has it', async () => {
  const ci: CiContext = {
    status: 'red',
    failures: [{ jobName: 'test', status: 'failed', excerpt: 'boom' }],
  };
  const { harness, reviewDispatch, input } = reviewCase(ci);

  await reviewDispatch(input);

  assert.deepEqual(harness.bus.published[0]?.payload, {
    trigger: 'push',
    mode: 'standard',
    ci,
  });
});

void test('a second dispatch of the same review is a duplicate', async () => {
  const { harness, reviewDispatch, input } = reviewCase();

  assert.equal(await reviewDispatch(input), 'dispatched');
  assert.equal(await reviewDispatch(input), 'duplicate');
  assert.equal(harness.bus.published.length, 1);
});

void test('a moved head is stale and publishes nothing', async () => {
  const { harness, reviewDispatch, input } = reviewCase();
  harness.reader.diffRefs.set(`group/app\u0000${String(42)}`, {
    ...sampleDiffRefs(),
    headSha: 'd'.repeat(40),
  });

  assert.equal(await reviewDispatch(input), 'stale-head');
  assert.deepEqual(harness.bus.published, []);
});

void test('missing diff refs are not ready and write no ledger row', async () => {
  const { harness, reviewDispatch, input, id } = reviewCase();
  harness.reader.diffRefs.clear();

  assert.equal(await reviewDispatch(input), 'not-ready');
  assert.deepEqual(harness.bus.published, []);
  assert.equal(await harness.ledger.get(id), undefined);
});

void test('a failed bus leaves the ledger row dispatched', async () => {
  const { harness, reviewDispatch, input, id } = reviewCase();
  harness.bus.status = 'failed';

  assert.equal(await reviewDispatch(input), 'bus-unavailable');
  const row = await harness.ledger.get(id);
  assert.ok(row);
  assert.equal(row.status, 'dispatched');
});
