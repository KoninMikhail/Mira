/** CI failure text shared by the review prompt and the reply handler. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { CiContext } from '../../contracts/worker/index.ts';
import { ciFailuresText } from './ci-failures-text.ts';

void test('ci text reports unread CI', () => {
  assert.equal(ciFailuresText(undefined), '(none)');
});

void test('ci text reports a green CI run', () => {
  const ci: CiContext = { status: 'green', failures: [] };
  assert.equal(ciFailuresText(ci), '(no failed required jobs)');
});

void test('ci text reports a red run without job logs', () => {
  const ci: CiContext = { status: 'red', failures: [] };
  assert.equal(ciFailuresText(ci), '(required CI failed; job logs were not available)');
});

void test('ci text formats failed jobs and excerpts', () => {
  const ci: CiContext = {
    status: 'red',
    failures: [
      { jobName: 'test', status: 'failed', excerpt: 'boom' },
      { jobName: 'lint', status: 'failed' },
    ],
  };
  assert.equal(ciFailuresText(ci), '- test (failed)\n```\nboom\n```\n\n- lint (failed)');
});
