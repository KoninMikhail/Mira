/** Token usage sums. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sumUsage } from './sum-usage.ts';

void test('sumUsage returns undefined only when both sides are missing', () => {
  const left = { inputTokens: 1, outputTokens: 2, totalTokens: 3 };
  assert.equal(sumUsage(undefined, undefined), undefined);
  assert.deepEqual(sumUsage(left, undefined), left);
  assert.deepEqual(
    sumUsage(
      { ...left, cacheReadTokens: 1 },
      { inputTokens: 10, outputTokens: 20, totalTokens: 30 },
    ),
    { inputTokens: 11, outputTokens: 22, totalTokens: 33, cacheReadTokens: 1 },
  );
});
