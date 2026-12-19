/** Worker topology names and the assert order from 02-SPEC.md. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { workerTopologyNames } from './worker-topology-names.ts';

void test('workerTopologyNames uses the mira prefix', () => {
  const names = workerTopologyNames('mira');
  const { routeQueue, ...rest } = names;

  assert.deepEqual(rest, {
    commandExchange: 'mira.worker.commands',
    resultExchange: 'mira.worker.results',
    deadExchange: 'mira.worker.dlx',
    deadQueue: 'mira.worker.dead',
    resultQueue: 'mira.core.results',
  });
  assert.equal(routeQueue('default'), 'mira.worker.route.default');
});
