import assert from 'node:assert/strict';
import { test } from 'node:test';

import { mapUsage } from './map-usage.ts';

test('usage without cache or reasoning has only the three token counts', () => {
  assert.deepEqual(mapUsage({ input: 11, output: 7, reasoning: 0, cache: { read: 0, write: 0 } }), {
    inputTokens: 11,
    outputTokens: 7,
    totalTokens: 18,
  });
});

test('usage keeps cache and reasoning when they are positive', () => {
  assert.deepEqual(mapUsage({ input: 10, output: 5, reasoning: 3, cache: { read: 4, write: 2 } }), {
    inputTokens: 10,
    outputTokens: 5,
    totalTokens: 24,
    cacheReadTokens: 4,
    cacheWriteTokens: 2,
    reasoningTokens: 3,
  });
});
