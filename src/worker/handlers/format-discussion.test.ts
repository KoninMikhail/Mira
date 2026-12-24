/** Discussion scope, non-inline findings and stale locations. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { formatDiscussion } from './format-discussion.ts';
import type { AssistantPromptInput } from './types.ts';

const finding: AssistantPromptInput = {
  chatKind: 'thread',
  userMessage: '@mira suggest a fix',
  thread: [{ role: 'mira', body: '**Important** · bug · `app.scss:42`\nWrong selector' }],
};
const diff = 'diff --git a/app.scss b/app.scss\n@@ -42 +42 @@\n-old\n+new';

test('a non-inline finding uses its published location and the post-image only', () => {
  const text = formatDiscussion(finding, diff, []);
  assert.match(text, /Wrong selector.*Current diff near app.scss:42.*\+new/s);
  assert.doesNotMatch(text, /-old/);
});

test('stale, empty and ignored diffs keep the finding without highlighting unrelated code', () => {
  const stale = { ...finding, userMessage: 'Why?\n\nOriginal discussion location: app.scss:43' };
  for (const text of [
    formatDiscussion(stale, diff, []),
    formatDiscussion(finding, '', []),
    formatDiscussion(finding, diff, ['*.scss']),
    formatDiscussion(finding, diff.replace('+42 @@', '+42,0 @@'), []),
  ]) {
    assert.match(text, /Wrong selector/);
    assert.doesNotMatch(text, /Current diff|\+new/);
  }
});
