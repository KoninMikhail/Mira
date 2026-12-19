/** Review prompt wires shared CI text into the template. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { CiContext } from '../../../contracts/worker/index.ts';
import { renderReviewPrompt } from './prompt.ts';
import type { ReviewUnitContext } from './types.ts';

function unit(ci?: CiContext): ReviewUnitContext {
  return {
    mrIid: 7,
    headSha: 'sha',
    baseSha: 'b'.repeat(40),
    title: 'Title',
    description: 'Description',
    sourceBranch: 'feature',
    targetBranch: 'main',
    changedFiles: [],
    diff: '',
    ...(ci
      ? { ci }
      : {}),
  };
}

void test('renderReviewPrompt substitutes shared CI failure text', () => {
  const ci: CiContext = {
    status: 'red',
    failures: [
      { jobName: 'test', status: 'failed', excerpt: 'boom' },
      { jobName: 'lint', status: 'failed' },
    ],
  };
  assert.equal(renderReviewPrompt('{{ci.status}}', unit(ci), []), 'red');
  assert.equal(
    renderReviewPrompt('{{ci.failures}}', unit(ci), []),
    '- test (failed)\n```\nboom\n```\n\n- lint (failed)',
  );
});
