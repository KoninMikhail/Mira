/** Offline routing, context, spelling and the boundaries of dictionary matches. */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { ChatContext } from '../../contracts/worker/index.ts';
import { memoryPhrase, searchIntents } from './intent-search.ts';
import { intentVocabulary } from './intent-vocabulary.ts';

function lookup(text: string, context: ChatContext = 'mr') {
  return searchIntents(memoryPhrase(text), [], context).local;
}

test('every expanded utterance is unique, eligible and maps to its intended action', () => {
  const phrases = new Set<string>();
  for (const [label, list] of Object.entries(intentVocabulary)) {
    const context = ['ignore', 'unignore', 'fixed'].includes(label)
      ? 'finding'
      : 'mr';
    const scoped = label === 'fixed'
      ? 'check_fix'
      : label;
    const expected = label === 'followup'
      ? 'review'
      : scoped;
    for (const text of list) {
      assert.ok(!phrases.has(text), text);
      phrases.add(text);
      const result = lookup(text, context);
      assert.equal(result?.source, 'dictionary', text);
      assert.equal(result.decision.intent, expected, text);
    }
  }
  assert.ok(phrases.size >= 500);
});

test('word order, forms, case and politeness work without substring matches', () => {
  for (const [text, expected] of [
    ['Плиз, глянь ещё раз!', 'review'],
    ['ПРОВЕРЬ ВЕСЬ МР.', 'full_review'],
    ['Сборка прошла??', 'pipeline_status'],
    ['че с пайпом?', 'pipeline_status'],
    ['Как дела с проверками?', 'pipeline_status'],
    ['Why did CI fail?', 'explain'],
    ['Please, check my patch!', 'check_fix'],
    ['как попросить ревью?', 'help'],
    ['what do you suggest?', 'suggest'],
    ['где ревью?', 'status'],
    ['thanks!', 'conversation'],
  ] as const)
    assert.equal(lookup(text)?.decision.intent, expected, text);
  for (const text of [
    'не глянь еще раз',
    'не переписывай описание',
    'do not review the diff',
    'если сборка прошла проверь весь мр',
    'глянь еще раз но не ревью',
    'проверь мр и причеши шапку',
    'почему проверяешь весь мр',
    'ревью это что',
    'это задумано',
    'а так?',
    'скрой замечание',
    'проверь `fix`',
    'неизвестная просьба',
  ])
    assert.equal(lookup(text), undefined, text);
});

test('short requests resolve only in their intended context and questions cannot order writes', () => {
  assert.deepEqual(lookup('посмотри еще раз', 'summary')?.decision, {
    intent: 'review',
    mode: 'run',
  });
  assert.deepEqual(lookup('посмотри еще раз', 'thread')?.decision, {
    intent: 'review',
    mode: 'ask',
  });
  assert.equal(lookup('посмотри еще раз', 'finding')?.decision.intent, 'check_fix');
  assert.equal(lookup('а так?', 'finding')?.decision.intent, 'check_fix');
  assert.equal(lookup('забей', 'finding')?.decision.intent, 'ignore');
  assert.equal(lookup('причеши шапку?')?.decision.mode, 'ask');
});

test('one long-token typo is bounded; extra words, multiple errors and short tokens never qualify', () => {
  for (const text of [
    'что с пайпланом?',
    'что с пайплайномм?',
    'что с паиплайном?',
    'что с пайплйаном?',
  ]) {
    const result = lookup(text);
    assert.equal(result?.source, 'typo', text);
    assert.equal(result.decision.intent, 'pipeline_status');
  }
  assert.equal(lookup('что с пайплианом?'), undefined);
  assert.equal(lookup('проверь весь диффф'), undefined);
  assert.deepEqual(lookup('провреь весь мр')?.decision, { intent: 'full_review', mode: 'ask' });
  assert.equal(lookup('приеши шапук'), undefined);
  assert.equal(lookup('глянь но еще раз'), undefined);
});

test('project feedback wins over the bundled meaning and a rejection also disables typo reuse', () => {
  const override = { intent: 'check_fix' as const, confirmed: 1, rejected: 0 };
  for (const phrase of ['проверь изменения', 'проверь изменния']) {
    const row = { ...override, phrase };
    assert.equal(searchIntents(phrase, [row], 'mr').hit, 'check_fix');
    const result = searchIntents(phrase, [{ ...row, rejected: 1 }], 'mr');
    assert.equal(result.disputed, true);
    assert.equal(result.local, undefined);
  }
});
