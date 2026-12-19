import assert from 'node:assert/strict';
import { test } from 'node:test';

import { FakeTranslator } from './ports/fakes/index.ts';
import {
  UNAVAILABLE_REVIEW_NOTE,
  isUnavailableReview,
  pickUnavailableReviewSummary,
  unavailableReviewResult,
} from './unavailable-review.ts';

function unavailableTranslator(): FakeTranslator {
  return new FakeTranslator()
    .setList('ru', 'unavailable', 'auth', ['auth-first', 'auth-last'])
    .setText('ru', 'unavailable', 'footer.auth', 'Когда ключи обновят')
    .setList('ru', 'unavailable', 'output', ['пустой вывод, не ключи'])
    .setText('ru', 'unavailable', 'technical', 'Технически: {{detail}}')
    .setText('ru', 'unavailable', 'footer.output', 'позже');
}

void test('pickUnavailableReviewSummary: maps 0 and ~1 onto first and last auth messages', () => {
  const translator = unavailableTranslator();
  const first = pickUnavailableReviewSummary(translator, 'auth', () => 0);
  const last = pickUnavailableReviewSummary(translator, 'auth', () => 0.999);
  assert.equal(first, 'auth-first\n\nКогда ключи обновят');
  assert.equal(last, 'auth-last\n\nКогда ключи обновят');
});

void test('pickUnavailableReviewSummary: output kind does not blame keys and keeps detail', () => {
  const text = pickUnavailableReviewSummary(
    unavailableTranslator(),
    'output',
    () => 0,
    'no parseable findings',
  );
  assert.match(text, /не ключи/);
  assert.match(text, /Технически: no parseable findings/);
  assert.doesNotMatch(text, /Когда ключи обновят/);
});

void test('isUnavailableReview: only the sentinel degradation counts', () => {
  assert.equal(isUnavailableReview(unavailableReviewResult('x')), true);
  assert.equal(isUnavailableReview({ verdict: 'ok', summary: 'x', findings: [] }), false);
  assert.equal(
    isUnavailableReview({
      verdict: 'ok',
      summary: 'x',
      findings: [],
      degradations: ['Skipped review units: u1'],
    }),
    false,
  );
  assert.equal(UNAVAILABLE_REVIEW_NOTE, 'engine-unavailable');
});
