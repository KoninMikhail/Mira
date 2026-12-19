import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseReviewText } from './parse-review-text.ts';

void test('parseReviewText: strips a wrapping json fence and validates', () => {
  const text = '```json\n{"verdict":"ok","summary":"s","findings":[]}\n```';
  assert.deepEqual(parseReviewText(text), { verdict: 'ok', summary: 's', findings: [] });
});

void test('parseReviewText: throws SyntaxError when the text is not json', () => {
  assert.throws(() => parseReviewText('not json'), SyntaxError);
});

void test('parseReviewText: throws when the payload fails the findings schema', () => {
  assert.throws(
    () => parseReviewText('{"verdict":"maybe","summary":"s","findings":[]}'),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /Invalid review findings/);
      return true;
    },
  );
});
