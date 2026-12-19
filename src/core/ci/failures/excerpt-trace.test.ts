import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CI_TRACE_MAX_CHARS } from '../constants.ts';
import { excerptTrace } from './excerpt-trace.ts';

void test('excerptTrace: keeps short logs; tails long ones on a line boundary', () => {
  assert.equal(excerptTrace('ok\n'), 'ok');
  const long = `${'a'.repeat(CI_TRACE_MAX_CHARS)}\nTAIL`;
  const excerpt = excerptTrace(long, 8);
  assert.equal(excerpt.startsWith('…\n'), true);
  assert.match(excerpt, /TAIL/);
  assert.ok(excerpt.length <= 8 + 2);
});
