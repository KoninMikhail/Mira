import assert from 'node:assert/strict';
import { test } from 'node:test';

import { errorMessage } from './error-message.ts';

void test('errorMessage reads Error.message and stringifies other values', () => {
  assert.equal(errorMessage(new Error('boom')), 'boom');
  assert.equal(errorMessage('plain'), 'plain');
  assert.equal(errorMessage(undefined), 'undefined');
  assert.equal(errorMessage(null), 'null');
});
