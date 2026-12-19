import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ciOutcomeMayChange } from './ci-outcome-may-change.ts';

void test('ciOutcomeMayChange: red and timeout may still change', () => {
  assert.equal(ciOutcomeMayChange('red'), true);
  assert.equal(ciOutcomeMayChange('timeout'), true);
  assert.equal(ciOutcomeMayChange('green'), false);
  assert.equal(ciOutcomeMayChange('wait'), false);
});
