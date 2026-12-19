/** CI status text shared by the review prompt and the reply handler. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { CiContext } from '../../contracts/worker/index.ts';
import { ciStatusText } from './ci-status-text.ts';

void test('ci text reports unread CI', () => {
  assert.equal(ciStatusText(undefined), 'unknown (CI was not read for this run)');
});

void test('ci text reports a green CI run', () => {
  const ci: CiContext = { status: 'green', failures: [] };
  assert.equal(ciStatusText(ci), 'green');
});
