/** ChatOps status copy fills the model family and error footer. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { FakeTranslator } from '../ports/fakes/index.ts';
import { composeChatStatus } from './compose-chat-status.ts';

function translator(): FakeTranslator {
  return new FakeTranslator()
    .setText('ru', 'chatops', 'modelFallback', 'модельке')
    .setText('ru', 'chatops', 'errorFooter', 'footer')
    .setList('ru', 'chatops', 'queued.reply', ['Зову {{model}}.'])
    .setList('ru', 'chatops', 'error.rate-limit', ['Лимит {{model}}.']);
}

void test('composeChatStatus names Claude from the slug', () => {
  const text = composeChatStatus(
    translator(),
    { kind: 'queued', task: 'reply', model: 'claude-sonnet-4-5' },
    'ru',
    () => 0,
  );
  assert.equal(text, 'Зову Claude.');
});

void test('composeChatStatus falls back when the family is unknown', () => {
  const text = composeChatStatus(
    translator(),
    { kind: 'queued', task: 'reply', model: 'mystery' },
    'ru',
    () => 0,
  );
  assert.equal(text, 'Зову модельке.');
});

void test('composeChatStatus appends the error footer', () => {
  const text = composeChatStatus(
    translator(),
    { kind: 'error', error: 'rate-limit', model: 'deepseek-chat' },
    'ru',
    () => 0,
  );
  assert.equal(text, 'Лимит Deepseek.\n\nfooter');
});
