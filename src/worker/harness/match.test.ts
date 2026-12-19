/** Model id patterns: `*` is any run of characters; everything else is literal. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { matchesModel } from './match.ts';

const CASES: ReadonlyArray<[pattern: string, model: string, expected: boolean]> = [
  ['gpt-4o', 'gpt-4o', true],
  ['gpt-4o', 'gpt-4o-mini', false],
  ['gpt-*', 'gpt-4o-mini', true],
  ['gpt-*', 'gpt-', true],
  ['*', 'anything', true],
  ['*-mini', 'gpt-4o-mini', true],
  ['claude-*-5', 'claude-sonnet-5', true],
  ['claude-*-5', 'claude-sonnet-4', false],
  ['a.b', 'axb', false],
  ['a+b', 'a+b', true],
  ['GPT-*', 'gpt-4o', false],
];

test('matchesModel treats star as any run and everything else as literal', () => {
  for (const [pattern, model, expected] of CASES)
    assert.equal(matchesModel(pattern, model), expected, `${pattern} vs ${model}`);
});
