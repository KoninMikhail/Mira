/** Whether a pack lists the worker engine. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { testHarnessPack } from '../testing/fakes.ts';
import { packSupportsEngine } from './pack-supports-engine.ts';

test('a pack with no engines list supports every engine', () => {
  assert.equal(packSupportsEngine(testHarnessPack(), 'openai'), true);
});

test('a pack supports only the engines it lists', () => {
  const pack = testHarnessPack({ engines: ['cli'] });
  assert.equal(packSupportsEngine(pack, 'openai'), false);
  assert.equal(packSupportsEngine(pack, 'cli'), true);
});
