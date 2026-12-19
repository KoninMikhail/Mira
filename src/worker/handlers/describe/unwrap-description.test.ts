import assert from 'node:assert/strict';
import { test } from 'node:test';

import { unwrapDescription } from './unwrap-description.ts';

void test('unwrapDescription trims plain text and strips a short fence', () => {
  assert.equal(unwrapDescription('  plain text  '), 'plain text');
  assert.equal(unwrapDescription('```md\nx\n```'), 'x');
});
