import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isRecord } from './is-record.ts';

void test('isRecord accepts objects and rejects null and arrays', () => {
  assert.equal(isRecord({ a: 1 }), true);
  assert.equal(isRecord(new Date()), true);
  assert.equal(isRecord(null), false);
  assert.equal(isRecord([]), false);
  assert.equal(isRecord('x'), false);
  assert.equal(isRecord(undefined), false);
});
