import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ciContextForKind } from './ci-context-for-kind.ts';

void test('ciContextForKind: red keeps failures; green/timeout drop them', () => {
  const failures = [{ jobName: 'test', status: 'failed', excerpt: 'boom' }];
  assert.deepEqual(ciContextForKind('red', failures)?.failures, failures);
  assert.deepEqual(ciContextForKind('green', failures)?.failures, []);
  assert.equal(ciContextForKind('wait', failures), undefined);
});
