import assert from 'node:assert/strict';
import { test } from 'node:test';

import { classifyUnavailableMessage } from './classify-unavailable-message.ts';

test('classifyUnavailableMessage returns auth', () => {
  assert.equal(classifyUnavailableMessage('LLM rejected api key: status code 401'), 'auth');
});

test('classifyUnavailableMessage returns model', () => {
  assert.equal(classifyUnavailableMessage('unknown model gpt-x'), 'model');
});

test('classifyUnavailableMessage returns network', () => {
  assert.equal(classifyUnavailableMessage('connect ECONNREFUSED 10.0.0.1:443'), 'network');
});

test('classifyUnavailableMessage returns output', () => {
  assert.equal(classifyUnavailableMessage('could not parse'), 'output');
});
