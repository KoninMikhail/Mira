/** MR and file placeholders. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { ChangedFile } from '../../contracts/worker/index.ts';
import { mrValues } from './mr-values.ts';
import type { PromptMrView } from './types.ts';

function mrView(changedFiles: ChangedFile[], headSha = 'abc123def'): PromptMrView {
  return {
    mrIid: 42,
    headSha,
    baseSha: 'b'.repeat(40),
    title: 'Ship the fix',
    description: 'Details',
    sourceBranch: 'feature',
    targetBranch: 'main',
    changedFiles,
  };
}

const changedFiles: ChangedFile[] = [
  { path: 'a.ts', isNew: true, isDeleted: false, isBinary: false },
  { path: 'b.ts', oldPath: 'old.ts', isNew: false, isDeleted: false, isBinary: true },
];

void test('mrValues maps an MR view', () => {
  const view = mrView(changedFiles);
  const values = mrValues(view, ['**/*.lock']);

  assert.equal(Object.keys(values).includes('profile_guidance'), false);
  assert.equal(values['ignored_globs'], '**/*.lock');
  assert.equal(values['mr.iid'], '42');
  assert.equal(values['mr.sha'], view.headSha);
  assert.equal(mrValues(view, [])['mr.base_sha'], view.baseSha);
  assert.equal(values['changed_files'], '- a.ts [new]\n- b.ts [renamed from old.ts, binary]');
  assert.equal(mrValues(mrView([]), ['**/*.lock'])['changed_files'], '(none)');
});
