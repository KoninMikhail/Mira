import assert from 'node:assert/strict';
import { test } from 'node:test';

import { countBySeverity } from './count-by-severity.ts';

void test('countBySeverity: always returns all buckets', () => {
  assert.deepEqual(countBySeverity([]), { critical: 0, major: 0, minor: 0 });
});
