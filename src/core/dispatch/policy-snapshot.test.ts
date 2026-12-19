import assert from 'node:assert/strict';
import { test } from 'node:test';

import { policySnapshot } from './policy-snapshot.ts';
import { samplePolicy } from './sample-policy.ts';

void test('policySnapshot copies the review policy and the finding cap', () => {
  assert.deepEqual(policySnapshot(samplePolicy(), 25), {
    locale: 'en',
    strictness: 'balanced',
    ignoredGlobs: ['**/*.lock'],
    maxFindings: 25,
  });
});
