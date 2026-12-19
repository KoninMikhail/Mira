/** Unit tests for loopback address checks. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { isLoopbackAddress } from './is-loopback-address.ts';

void test('isLoopbackAddress accepts ipv4, ipv6, and ipv4-mapped', () => {
  assert.equal(isLoopbackAddress('127.0.0.1'), true);
  assert.equal(isLoopbackAddress('::1'), true);
  assert.equal(isLoopbackAddress('::ffff:127.0.0.1'), true);
  assert.equal(isLoopbackAddress('10.0.0.8'), false);
  assert.equal(isLoopbackAddress(undefined), false);
});
