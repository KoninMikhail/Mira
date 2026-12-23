/** Fast paths are conservative; only explicit positive feedback can teach a route. */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { IntentExample } from '../ports/index.ts';
import { memoryPhrase, searchIntents } from './intent-search.ts';

const example: IntentExample = {
  phrase: 'глянь еще раз',
  intent: 'review',
  confirmed: 1,
  rejected: 0,
};

test('semantic equivalents skip classification; nearby requests are ranked as examples only', () => {
  const rows: IntentExample[] = [
    { ...example, phrase: 'что с пайплайном', intent: 'pipeline_status' },
    example,
  ];
  assert.equal(searchIntents(memoryPhrase('Посмотри снова, пожалуйста!'), rows).hit, 'review');
  const near = searchIntents('проверь еще раз весь проект', rows);
  assert.equal(near.hit, undefined);
  assert.equal(near.examples[0]?.intent, 'review');
  for (const request of ['не глянь еще раз', 'глянь еще раз?', 'глянь еще раз только один фикс'])
    assert.equal(searchIntents(request, rows).hit, undefined);
});

test('disagreement or rejection disables automatic reuse', () => {
  for (const rows of [
    [{ ...example, rejected: 1 }],
    [example, { ...example, intent: 'check_fix' as const }],
  ]) {
    const result = searchIntents(example.phrase, rows);
    assert.equal(result.disputed, true);
    assert.equal(result.hit, undefined);
  }
});

test('exclude code, links, private identifiers and context-free follow-ups', () => {
  for (const request of [
    'давай ещё раз',
    'yes',
    '@someone',
    'test@example.org',
    'A-123',
    'пароль secret',
    '`foo()`',
    'https://git.test',
    'src/foo.ts',
    'x'.repeat(150),
  ])
    assert.equal(memoryPhrase(request), undefined, request);
});
