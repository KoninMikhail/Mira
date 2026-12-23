import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { CiJob } from '../../ports/index.ts';
import { requiredBlockingFailures } from './required-blocking-failures.ts';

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

void test('requiredBlockingFailures: skips optional jobs but includes failed manual gates', () => {
  assert.deepEqual(
    requiredBlockingFailures([
      job({ id: 1, name: 'test' }),
      job({ id: 2, name: 'lint', allowFailure: true }),
      job({ id: 3, name: 'deploy', when: 'manual' }),
      job({ id: 4, name: 'build', status: 'success' }),
      job({ id: 5, name: 'optional', when: 'manual', allowFailure: true }),
    ]).map((item) => item.name),
    ['test', 'deploy'],
  );
});
