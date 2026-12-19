import assert from 'node:assert/strict';
import { test } from 'node:test';

import { unavailableKindFor } from './unavailable-kind-for.ts';

void test('unavailableKindFor maps failure codes onto review copy', () => {
  assert.equal(unavailableKindFor('auth'), 'auth');
  assert.equal(unavailableKindFor('model'), 'model');
  for (const code of ['network', 'timeout', 'rate-limit', 'checkout'] as const)
    assert.equal(unavailableKindFor(code), 'network');
  for (const code of ['output', 'invalid', 'internal'] as const)
    assert.equal(unavailableKindFor(code), 'output');
});
