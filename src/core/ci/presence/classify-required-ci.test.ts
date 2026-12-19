import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { CiJob } from '../../ports/index.ts';
import { classifyRequiredCi } from './classify-required-ci.ts';
import { isOptionalManualJob } from './is-optional-manual-job.ts';

function job(overrides: Partial<CiJob> & Pick<CiJob, 'status'>): CiJob {
  return {
    id: overrides.id ?? 1,
    name: overrides.name ?? 'test',
    status: overrides.status,
    when: overrides.when ?? 'on_success',
    allowFailure: overrides.allowFailure ?? false,
  };
}

void test('classifyRequiredCi: ignores when:manual even if failed or pending', () => {
  assert.equal(
    classifyRequiredCi([
      job({ name: 'test', status: 'success' }),
      job({ name: 'deploy', status: 'manual', when: 'manual' }),
    ]),
    'green',
  );
  assert.equal(
    classifyRequiredCi([
      job({ name: 'test', status: 'success' }),
      job({ name: 'deploy', status: 'failed', when: 'manual' }),
    ]),
    'green',
  );
  assert.equal(classifyRequiredCi([job({ status: 'pending', when: 'manual' })]), 'none');
  assert.equal(isOptionalManualJob(job({ status: 'manual', when: 'manual' })), true);
});

void test('classifyRequiredCi: running / green / red / none', () => {
  assert.equal(classifyRequiredCi([]), 'none');
  assert.equal(classifyRequiredCi([job({ status: 'running' })]), 'running');
  assert.equal(classifyRequiredCi([job({ status: 'pending' })]), 'running');
  assert.equal(classifyRequiredCi([job({ status: 'success' })]), 'green');
  assert.equal(classifyRequiredCi([job({ status: 'skipped' })]), 'green');
  assert.equal(classifyRequiredCi([job({ status: 'failed' })]), 'red');
  assert.equal(classifyRequiredCi([job({ status: 'canceled' })]), 'red');
});

void test('classifyRequiredCi: allow_failure failure does not paint the wait red', () => {
  assert.equal(
    classifyRequiredCi([
      job({ name: 'test', status: 'success' }),
      job({ name: 'flaky', status: 'failed', allowFailure: true }),
    ]),
    'green',
  );
  assert.equal(
    classifyRequiredCi([
      job({ name: 'test', status: 'failed' }),
      job({ name: 'flaky', status: 'failed', allowFailure: true }),
    ]),
    'red',
  );
});
