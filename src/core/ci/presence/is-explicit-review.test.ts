import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isExplicitReview } from './is-explicit-review.ts';

void test('isExplicitReview: only manual and chatops', () => {
  assert.equal(isExplicitReview('manual'), true);
  assert.equal(isExplicitReview('chatops'), true);
  assert.equal(isExplicitReview('push'), false);
});
