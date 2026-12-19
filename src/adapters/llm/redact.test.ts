/** Secret redaction replaces known values and skips blanks. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { redactSecrets } from './redact.ts';

test('redactSecrets replaces every copy of a secret', () => {
  assert.equal(redactSecrets('a sk-1 b sk-1', ['sk-1']), 'a *** b ***');
});

test('redactSecrets ignores empty secrets', () => {
  assert.equal(redactSecrets('abc', ['']), 'abc');
});

test('redactSecrets replaces each listed secret', () => {
  assert.equal(redactSecrets('x1 y2', ['x1', 'y2']), '*** ***');
});
