import assert from 'node:assert/strict';
import { test } from 'node:test';

import { FakeClock } from './fake-clock.ts';

void test('FakeClock: is deterministic and advances on demand', () => {
  const clock = new FakeClock(new Date('2026-01-01T00:00:00.000Z'));
  assert.equal(clock.now().toISOString(), '2026-01-01T00:00:00.000Z');

  clock.advance(1500);
  assert.equal(clock.now().toISOString(), '2026-01-01T00:00:01.500Z');
  // now() returns a copy: mutating it must not affect the clock.
  clock.now().setFullYear(2000);
  assert.equal(clock.now().toISOString(), '2026-01-01T00:00:01.500Z');
});
