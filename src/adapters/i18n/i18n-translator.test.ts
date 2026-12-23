/**
 * Catalog smoke tests: Russian chrome stays byte-compatible, English resolves,
 * and the presence / unavailable pools keep the sizes core used to assert.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { I18nTranslator } from './i18n-translator.ts';

void test('publisher chrome: Russian verdict and singular tally stay the old copy', () => {
  const translator = new I18nTranslator();
  assert.equal(translator.text('ru', 'publisher', 'verdict.ok'), 'можно мержить');
  assert.equal(translator.text('ru', 'publisher', 'tally.major', { count: 1 }), '1 важное');
  assert.equal(translator.text('ru', 'publisher', 'tally.major', { count: 2 }), '2 важных');
  assert.equal(
    translator.text('ru', 'publisher', 'summary.found', { tally: '1 важное' }),
    'Нашла: **1 важное**.',
  );
});

void test('publisher chrome: English verdict and tally', () => {
  const translator = new I18nTranslator();
  assert.equal(translator.text('en', 'publisher', 'verdict.blockers'), 'do not merge this');
  assert.equal(translator.text('en', 'publisher', 'tally.critical', { count: 1 }), '1 critical');
  assert.equal(translator.text('en', 'publisher', 'tally.critical', { count: 3 }), '3 critical');
});

void test('presence pools: russian lines stay long enough and english wait is english', () => {
  const translator = new I18nTranslator();
  assert.ok(translator.list('ru', 'presence', 'wait').length >= 20);
  assert.ok(translator.list('ru', 'presence', 'green').length >= 8);
  assert.ok(translator.list('ru', 'presence', 'red').length >= 8);
  assert.ok(translator.list('ru', 'presence', 'none').length >= 8);
  assert.ok(translator.list('ru', 'presence', 'rereview').length >= 8);

  const wait = [
    translator.list('en', 'presence', 'wait')[0],
    translator.text('en', 'presence', 'waitFooter'),
  ].join('\n\n');
  assert.match(wait, /Required tests go first/);
  assert.match(wait, /@mira review/);
  assert.equal(wait.includes('Такс'), false);
});

void test('unavailable catalogs do not name cursor or xray', () => {
  const translator = new I18nTranslator();
  const texts = [
    ...translator.list('ru', 'unavailable', 'auth'),
    ...translator.list('ru', 'unavailable', 'model'),
    ...translator.list('ru', 'unavailable', 'network'),
    ...translator.list('ru', 'unavailable', 'output'),
    translator.text('ru', 'unavailable', 'footer.auth'),
    translator.text('ru', 'unavailable', 'footer.model'),
    translator.text('ru', 'unavailable', 'footer.network'),
    translator.text('ru', 'unavailable', 'footer.output'),
  ];
  assert.ok(texts.length > 0);
  const joined = texts.join('\n');
  assert.doesNotMatch(joined, /cursor/i);
  assert.doesNotMatch(joined, /xray/i);
});

void test('chatops catalogs load queued and error pools', () => {
  const translator = new I18nTranslator();
  assert.ok(translator.list('ru', 'chatops', 'queued.reply').length >= 20);
  assert.ok(translator.list('ru', 'chatops', 'queued.review').length >= 20);
  assert.ok(translator.list('ru', 'chatops', 'queued.rewrite').length >= 20);
  assert.ok(translator.list('ru', 'chatops', 'error.rate-limit').length >= 8);
  assert.ok(translator.list('en', 'chatops', 'queued.reply').length >= 20);
  assert.match(translator.list('en', 'chatops', 'queued.review')[0] ?? '', /review/i);
});
