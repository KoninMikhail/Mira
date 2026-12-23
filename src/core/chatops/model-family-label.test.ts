/** Family labels used in ChatOps status lines. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { modelFamilyLabel } from './model-family-label.ts';

void test('modelFamilyLabel names known families and skips unknown slugs', () => {
  assert.equal(modelFamilyLabel('claude-sonnet-4-5'), 'Claude');
  assert.equal(modelFamilyLabel('deepseek-chat'), 'Deepseek');
  assert.equal(modelFamilyLabel('cursor-grok-4.6-high-fast'), 'Grok');
  assert.equal(modelFamilyLabel('gpt-test'), 'GPT');
  assert.equal(modelFamilyLabel('mystery-1'), undefined);
  assert.equal(modelFamilyLabel('  '), undefined);
});
