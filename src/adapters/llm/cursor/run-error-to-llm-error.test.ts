import assert from 'node:assert/strict';
import { test } from 'node:test';

import { LlmError } from '../../../worker/ports/llm.ts';
import { runErrorToLlmError } from './run-error-to-llm-error.ts';

const SECRET = 'sk-1';

test('structured output codes map to output', () => {
  const notJson = runErrorToLlmError(
    { message: 'bad', code: 'structured_output_not_json' },
    SECRET,
  );
  assert.ok(notJson instanceof LlmError);
  assert.equal(notJson.code, 'output');
  assert.equal(
    notJson.message,
    'LLM output does not match the schema: structured_output_not_json\nbad',
  );

  const mismatch = runErrorToLlmError(
    { message: 'bad', code: 'structured_output_schema_mismatch' },
    SECRET,
  );
  assert.equal(mismatch.code, 'output');
  assert.equal(
    mismatch.message,
    'LLM output does not match the schema: structured_output_schema_mismatch\nbad',
  );
});

test('a run limit code maps to truncated', () => {
  const mapped = runErrorToLlmError({ message: 'cap', code: 'run_limit_reached' }, SECRET);
  assert.equal(mapped.code, 'truncated');
  assert.equal(mapped.message, 'LLM run limit reached\ncap');
});

test('an unknown run code is internal and redacted', () => {
  const mapped = runErrorToLlmError({ message: 'x sk-1', code: 'boom' }, SECRET);
  assert.equal(mapped.code, 'internal');
  assert.equal(mapped.message, 'LLM run failed (boom)\nx ***');
});

test('a missing run error is internal', () => {
  const mapped = runErrorToLlmError(undefined, SECRET);
  assert.equal(mapped.code, 'internal');
  assert.equal(mapped.message, 'LLM run failed');
});

test('an empty run message omits the detail line', () => {
  const mapped = runErrorToLlmError({ message: '' }, SECRET);
  assert.equal(mapped.code, 'internal');
  assert.equal(mapped.message, 'LLM run failed');
});
