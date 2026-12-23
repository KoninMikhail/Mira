/** ChatOps error copy buckets. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { chatErrorKind } from './chat-error-kind.ts';

void test('chatErrorKind keeps rate-limit separate from network', () => {
  assert.equal(chatErrorKind('rate-limit'), 'rate-limit');
  assert.equal(chatErrorKind('timeout'), 'timeout');
  assert.equal(chatErrorKind('checkout'), 'network');
  assert.equal(chatErrorKind('internal'), 'generic');
  assert.equal(chatErrorKind('auth'), 'auth');
});
