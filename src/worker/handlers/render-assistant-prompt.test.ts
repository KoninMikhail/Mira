/** Shared assistant prompt: chat placeholders. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sampleDescribeCommand } from '../../contracts/worker/fixtures.ts';
import { promptMrView } from '../shared/index.ts';
import { renderAssistantPrompt } from './render-assistant-prompt.ts';
import type { AssistantPromptInput } from './types.ts';

const TEMPLATE = 'K={{chat.kind}} U={{chat.user_message}} T={{chat.thread}} M={{mr.title}}';

const emptyThread: AssistantPromptInput = {
  chatKind: 'thread',
  userMessage: 'why?',
  thread: [],
};

void test('renderAssistantPrompt fills chat placeholders and the MR title', () => {
  const view = promptMrView(sampleDescribeCommand(), undefined);
  assert.equal(
    renderAssistantPrompt(TEMPLATE, view, emptyThread, []),
    'K=thread U=why? T=(empty — first message in this conversation) M=Add parser',
  );
});
