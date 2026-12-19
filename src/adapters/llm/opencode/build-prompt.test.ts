import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildPrompt } from './build-prompt.ts';
import { OPENCODE_JSON_INSTRUCTION } from './open-code-json-instruction.ts';

test('text messages are joined with a blank line', () => {
  assert.equal(
    buildPrompt({
      messages: [
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'hi' },
      ],
      output: { type: 'text' },
    }),
    'sys\n\nhi',
  );
});

test('json output appends the JSON-only instruction', () => {
  assert.equal(
    buildPrompt({
      messages: [
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'hi' },
      ],
      output: { type: 'json', schemaName: 'review' },
    }),
    `sys\n\nhi\n\n${OPENCODE_JSON_INSTRUCTION}`,
  );
});

test('an assistant message is labeled as an earlier reply', () => {
  assert.equal(
    buildPrompt({
      messages: [
        { role: 'user', content: 'q1' },
        { role: 'assistant', content: 'a1' },
        { role: 'user', content: 'q2' },
      ],
      output: { type: 'text' },
    }),
    'q1\n\nEarlier assistant reply:\na1\n\nq2',
  );
});

test('an empty message list is an empty prompt', () => {
  assert.equal(buildPrompt({ messages: [], output: { type: 'text' } }), '');
});
