import assert from 'node:assert/strict';
import { test } from 'node:test';

import { skipsCiWait } from './skips-ci-wait.ts';

void test('skipsCiWait: only manual and chatops', () => {
  assert.equal(skipsCiWait('manual'), true);
  assert.equal(skipsCiWait('chatops'), true);
  assert.equal(skipsCiWait('open'), false);
  assert.equal(skipsCiWait('poll'), false);
});
