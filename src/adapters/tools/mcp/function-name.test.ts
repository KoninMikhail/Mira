import assert from 'node:assert/strict';
import test from 'node:test';

import { functionName } from './function-name.ts';

void test('function names are server-prefixed', () => {
  assert.equal(functionName('tasks', 'get_card'), 'tasks__get_card');
  assert.throws(() => functionName('tasks', 'x'.repeat(70)), /too long/);
});
