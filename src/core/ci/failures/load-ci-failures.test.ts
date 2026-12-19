import assert from 'node:assert/strict';
import { test } from 'node:test';

import { FakeVcsCiReader } from '../../ports/fakes/index.ts';
import type { CiJob } from '../../ports/index.ts';
import { loadCiFailures } from './load-ci-failures.ts';

function job(overrides: Partial<CiJob>): CiJob {
  return {
    id: 1,
    name: 'test',
    status: 'failed',
    when: 'on_success',
    allowFailure: false,
    ...overrides,
  };
}

void test('loadCiFailures: attaches excerpts; missing trace is not fatal', async () => {
  const reader = new FakeVcsCiReader();
  reader.traces.set(1, 'FAIL boom');
  reader.traceFail = undefined;

  const withLog = await loadCiFailures(reader, 'group/app', [job({ id: 1, name: 'test' })]);
  assert.equal(withLog[0]?.excerpt, 'FAIL boom');

  const failing = new FakeVcsCiReader();
  failing.traceFail = new Error('404');
  const without = await loadCiFailures(failing, 'group/app', [job({ id: 9, name: 'test' })]);
  assert.equal(without[0]?.jobName, 'test');
  assert.equal(without[0]?.excerpt, undefined);
});
