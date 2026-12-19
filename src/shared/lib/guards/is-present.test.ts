/** `isPresent` keeps every value except `undefined`, including `null`. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isPresent } from './is-present.ts';

void test('isPresent drops undefined and keeps null and other values', () => {
  assert.equal(isPresent(undefined), false);
  assert.equal(isPresent(null), true);
  assert.equal(isPresent(0), true);
  assert.equal(isPresent(''), true);
  assert.equal(isPresent(false), true);
});
