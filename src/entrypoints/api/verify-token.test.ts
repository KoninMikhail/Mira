/** Unit tests for GitLab webhook token verification. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { verifyToken } from './verify-token.ts';

void test('verifyToken accepts matching token', () => {
  assert.equal(verifyToken('secret-value', 'secret-value'), true);
});

void test('verifyToken rejects mismatched token', () => {
  assert.equal(verifyToken('wrong', 'secret-value'), false);
  assert.equal(verifyToken(undefined, 'secret-value'), false);
});

void test('verifyToken skips verification when secret is empty', () => {
  assert.equal(verifyToken(undefined, ''), true);
  assert.equal(verifyToken('anything', ''), true);
});
