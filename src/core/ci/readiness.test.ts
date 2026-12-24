/** Review readiness stays separate from GitLab's aggregate pipeline status. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readiness } from './readiness.ts';

const job = { id: 1, name: 'test', when: 'on_success', status: 'success', allowFailure: false };
const snapshot = { description: '', mergeStatus: 'mergeable', jobs: [job] };

void test('optional jobs never delay a review or turn a successful run red', () => {
  const extra = { ...job, id: 2, name: 'report', status: 'running', allowFailure: true };
  const jobs = [job, extra];
  const running = readiness({ ...snapshot, jobs, pipelineStatus: 'running' });
  assert.equal(running.ci, 'green');
  assert.equal(running.total, 1);
  extra.status = 'failed';
  const warning = readiness({ ...snapshot, jobs, pipelineStatus: 'success' });
  assert.equal(warning.ci, 'warning');
  assert.equal(warning.warnings, 1);
  assert.equal(warning.canApprove, true);
  assert.equal(readiness({ ...snapshot, jobs, pipelineStatus: 'failed' }).ci, 'red');
});

void test('waiting for manual gate, canceled, timeout and missing API data never look successful', () => {
  const jobs = [
    { ...job, status: 'manual' },
    { ...job, id: 2, status: 'created' },
  ];
  assert.equal(readiness({ ...snapshot, jobs }).ci, 'blocked');
  assert.equal(readiness({ ...snapshot, pipelineStatus: 'canceled' }).ci, 'canceled');
  assert.equal(readiness({ ...snapshot, pipelineStatus: 'running' }, true).ci, 'timeout');
  assert.equal(readiness({ ...snapshot, ciUnavailable: true }).ci, 'unknown');
  for (const pipelineStatus of ['failed', 'running', 'blocked', 'manual', 'canceled'])
    assert.equal(readiness({ ...snapshot, pipelineStatus }).canApprove, false);
});

void test('has_conflicts=false while GitLab checks mergeability is not approval', () => {
  for (const mergeStatus of ['conflict', 'checking', 'unchecked', 'need_rebase', 'ci_must_pass'])
    assert.equal(readiness({ ...snapshot, mergeStatus, hasConflicts: false }).canApprove, false);
  assert.equal(readiness({ ...snapshot, hasConflicts: true }).merge, 'conflict');
  assert.equal(readiness({ ...snapshot, mergeStatus: 'not_approved' }).canApprove, true);
});

void test('a closed or merged MR is never eligible for approval', () => {
  for (const state of ['closed', 'merged'])
    assert.equal(readiness({ ...snapshot, state }).canApprove, false);
});
