import assert from 'node:assert/strict';
import { test } from 'node:test';

import { classifyOpenCodeMessage } from './classify-opencode-message.ts';

test('an empty provider message is an internal failure', () => {
  assert.deepEqual(classifyOpenCodeMessage(''), {
    code: 'internal',
    prefix: 'LLM request failed',
  });
});
