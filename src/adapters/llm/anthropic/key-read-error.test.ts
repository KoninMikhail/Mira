import assert from 'node:assert/strict';
import { test } from 'node:test';

import { KeyReadError } from './key-read-error.ts';

test('KeyReadError exposes its name', () => {
  const error = new KeyReadError('K is empty');
  assert.equal(error.name, 'KeyReadError');
  assert.equal(error.message, 'K is empty');
});
