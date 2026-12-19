import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formatCiSection } from './format-ci-section.ts';

void test('formatCiSection is empty when CI was not sent', () => {
  assert.equal(formatCiSection(undefined), '');
});

void test('formatCiSection renders a green run with no failed jobs', () => {
  assert.equal(
    formatCiSection({ status: 'green', failures: [] }),
    '\n\n# CI status\ngreen\n(no failed required jobs)',
  );
});

void test('formatCiSection renders a red run with a job excerpt', () => {
  assert.equal(
    formatCiSection({
      status: 'red',
      failures: [{ jobName: 'test', status: 'failed', excerpt: 'boom' }],
    }),
    '\n\n# CI status\nred\n- test (failed)\n```\nboom\n```',
  );
});
