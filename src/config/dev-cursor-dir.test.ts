/** CUR-04: repository development rules stay when the runtime drops Cursor. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';

void test('repository .cursor/rules directory stays', () => {
  assert.equal(existsSync('.cursor/rules'), true);
});
