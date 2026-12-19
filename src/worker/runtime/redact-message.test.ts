import assert from 'node:assert/strict';
import { test } from 'node:test';

import { redactMessage } from './redact-message.ts';

test('redactMessage hides credentials embedded in a URL', () => {
  assert.equal(
    redactMessage('clone https://oauth2:glpat-abc123@gitlab.example.com/g/a.git failed'),
    'clone https://***@gitlab.example.com/g/a.git failed',
  );
});

test('redactMessage hides a bearer token', () => {
  assert.equal(
    redactMessage('Authorization: Bearer sk-live-1234567890'),
    'Authorization: Bearer ***',
  );
});

test('redactMessage hides a long mixed token', () => {
  assert.equal(redactMessage(`key ${'A1b2'.repeat(10)}`), 'key ***');
});

test('redactMessage keeps a lowercase commit sha', () => {
  const sha = 'a'.repeat(40);
  assert.equal(redactMessage(`head ${sha} missing`), `head ${sha} missing`);
});

test('redactMessage truncates to 400 characters', () => {
  const truncated = redactMessage('x'.repeat(500));
  assert.equal(truncated.length, 400);
  assert.equal(truncated.endsWith('…'), true);
});
