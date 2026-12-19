import assert from 'node:assert/strict';
import { test } from 'node:test';

import { foldCiIntoPromptVersion } from './fold-ci-into-prompt-version.ts';

void test('foldCiIntoPromptVersion: folds settled outcome, ignores wait and undefined', () => {
  assert.equal(foldCiIntoPromptVersion('review.v1', undefined), 'review.v1');
  assert.equal(foldCiIntoPromptVersion('review.v1', 'wait'), 'review.v1');
  assert.equal(foldCiIntoPromptVersion('review.v1', 'red'), 'review.v1+ci.red');
  assert.equal(
    foldCiIntoPromptVersion('review.v1+python@abc', 'green'),
    'review.v1+python@abc+ci.green',
  );
});
