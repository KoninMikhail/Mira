import assert from 'node:assert/strict';
import { test } from 'node:test';

import { reviewCommandId } from './review-command-id.ts';
import { sampleReviewJob } from './sample-review-job.ts';
import { sampleReviewKey } from './sample-review-key.ts';

const headSha = 'a'.repeat(40);

void test('reviewCommandId pins the project, SHA, and prompt version', () => {
  assert.equal(
    reviewCommandId(sampleReviewKey(), sampleReviewJob('push')),
    `review:group/app:42:${headSha}:review.v5`,
  );
});

void test('reviewCommandId suffixes explicit triggers with the enqueue time', () => {
  const key = sampleReviewKey();
  const base = `review:group/app:42:${headSha}:review.v5`;
  const stamped = `${base}:2026-01-01T00:00:00.000Z`;
  assert.equal(reviewCommandId(key, sampleReviewJob('chatops')), stamped);
  assert.equal(reviewCommandId(key, sampleReviewJob('manual')), stamped);
  assert.equal(reviewCommandId(key, sampleReviewJob('poll')), base);
  assert.equal(reviewCommandId(key, sampleReviewJob('push')), base);
});
