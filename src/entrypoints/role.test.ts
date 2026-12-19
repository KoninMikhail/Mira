import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseRole } from './role.ts';

void test('parseRole returns api and orchestrator', () => {
  assert.equal(parseRole('api'), 'api');
  assert.equal(parseRole('orchestrator'), 'orchestrator');
});

void test('parseRole rejects ROLE=poller', () => {
  assert.throws(() => parseRole('poller'), {
    message: 'ROLE=poller was removed: reviews start from webhooks (see MIRA_AUTO_WEBHOOK).',
  });
});

void test('parseRole rejects ROLE=worker', () => {
  assert.throws(() => parseRole('worker'), /ROLE=worker was removed/);
});

void test('parseRole rejects a missing or unknown role', () => {
  assert.throws(() => parseRole(undefined), /Unknown ROLE: {2}\(expected api\|orchestrator\)/);
  assert.throws(() => parseRole('nope'), /Unknown ROLE: nope \(expected api\|orchestrator\)/);
});
