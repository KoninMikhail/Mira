import assert from 'node:assert/strict';
import { test } from 'node:test';

import { OPENCODE_JSON_INSTRUCTION } from './open-code-json-instruction.ts';

test('the JSON instruction is the fixed sentence', () => {
  assert.equal(
    OPENCODE_JSON_INSTRUCTION,
    'Reply with one JSON object only. Do not wrap it in code fences and do not add any other text.',
  );
});
