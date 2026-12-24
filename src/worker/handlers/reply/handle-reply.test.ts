/** Reply handler: trimmed body, chat channel, optional CI section, empty output. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sampleReplyCommand, sampleRoutedReply } from '../../../contracts/worker/fixtures.ts';
import type { CiContext, ReplyCommand } from '../../../contracts/worker/index.ts';
import { isPresent } from '../../../shared/lib/guards/index.ts';
import { HandlerFailure, type HandlerContext } from '../../runtime/index.ts';
import {
  FakeClock,
  FakeLlmRunner,
  testHarnessPack,
  FakeWorkspace,
  silentLogger,
  type FakeLlmStep,
} from '../../testing/index.ts';
import { createReplyHandler } from './handle-reply.ts';

const TEMPLATE = 'K={{chat.kind}} U={{chat.user_message}} T={{chat.thread}}';
const DIFF = 'DIFF';
const RULES = 'RULES';

void test('classification sees only the conversation and project examples, not model tools or diff', async () => {
  const decision = { intent: 'ignore', mode: 'ask' };
  const { ctx, llm } = harness({ steps: [JSON.stringify(decision)] });
  const result = await createReplyHandler().handle({
    ...ctx,
    command: sampleRoutedReply(),
    harness: testHarnessPack({ files: { 'prompts/intent.md': 'classify' } }),
  });
  assert.deepEqual(result.output.decision, decision);
  assert.equal(llm.tasks.length, 1);
  assert.equal(llm.tasks[0]?.tools, undefined);
  assert.equal(llm.tasks[0]?.workspaceDir, undefined);
  assert.match(userContent(llm), /check the fix/);
  assert.doesNotMatch(userContent(llm), /DIFF|RULES/);
});

void test('unknown tools, prose and supplied arguments fall back to chat without authority', async () => {
  for (const answer of [
    'merge',
    '{"intent":"approve","mode":"run"}',
    '{"intent":"ignore","mode":"run","fingerprint":"bad"}',
    '{"intent":"check_fix","mode":"run"}',
  ]) {
    const { ctx, llm } = harness({ steps: [answer, 'Normal answer'] });
    const result = await createReplyHandler().handle({
      ...ctx,
      command: sampleRoutedReply(),
      harness: testHarnessPack({ files: { 'prompts/intent.md': 'classify' } }),
    });
    assert.equal(result.output.body, 'Normal answer');
    assert.equal(
      result.output.decision?.intent,
      answer.includes('check_fix')
        ? 'check_fix'
        : undefined,
    );
    assert.equal(llm.tasks.length, 2);
    assert.match(llm.tasks[1]?.messages[1]?.content ?? '', /DIFF/);
  }
});

function harness(
  options: { steps?: FakeLlmStep[]; channel?: 'thread' | 'root'; ci?: CiContext } = {},
): {
  ctx: HandlerContext<ReplyCommand>;
  llm: FakeLlmRunner;
} {
  const base = sampleReplyCommand();
  const payload = { ...base.payload };
  if (isPresent(options.channel))
    payload.channel = options.channel;
  if (isPresent(options.ci))
    payload.ci = options.ci;
  const command: ReplyCommand = { ...base, payload };
  const llm = new FakeLlmRunner(options.steps ?? []);
  const ctx: HandlerContext<ReplyCommand> = {
    command,
    workspace: new FakeWorkspace({ diff: DIFF, rules: RULES }),
    llm,
    harness: testHarnessPack({ files: { 'prompts/assistant.md': TEMPLATE } }),
    tools: undefined,
    signal: new AbortController().signal,
    deadlineAt: new Date(Date.now() + 60_000),
    logger: silentLogger,
    clock: new FakeClock(),
  };
  return { ctx, llm };
}

function userContent(llm: FakeLlmRunner): string {
  const task = llm.tasks[0];
  assert.ok(task);
  assert.equal(task.messages.length, 2);
  assert.deepEqual(task.output, { type: 'text' });
  const content = task.messages[1]?.content;
  assert.ok(content);
  return content;
}

void test('reply returns the trimmed body and renders the thread prompt', async () => {
  const handler = createReplyHandler();
  const { ctx, llm } = harness({ steps: ['  Because.  '] });
  const result = await handler.handle(ctx);
  const user = userContent(llm);

  assert.equal(handler.kind, 'reply');
  assert.equal(handler.needsWorkspace, true);
  assert.deepEqual(result.output, { body: 'Because.' });
  assert.deepEqual(result.degradations, []);
  assert.equal(
    user,
    'K=thread U=Why? T=### Original discussion\n\n- **mira**\nFinding text\n\n# Unified diff\nDIFFRULES',
  );
  assert.equal(user.includes('# CI status'), false);
});

void test('a short follow-up puts the original finding and matching code beside the question', async () => {
  const { ctx, llm } = harness({ steps: ['{"intent":"suggest","mode":"run"}', 'Fix'] });
  const command = sampleRoutedReply();
  command.payload.question.body =
    '@mira предложи своё исправление\n\nOriginal discussion location: resources/css/app.scss:2616';
  command.payload.thread = [
    { role: 'mira', body: '.switch-inline span affects .el-switch__core' },
    { role: 'user', body: 'Only in forms?' },
  ];
  const diff = [
    'diff --git a/other.scss b/other.scss',
    '@@ -2616 +2616 @@',
    '-other',
    '+unrelated',
    'diff --git a/resources/css/app.scss b/resources/css/app.scss',
    '@@ -1 +1 @@',
    '-old',
    '+unrelated',
    '@@ -2615,2 +2615,2 @@',
    ' .switch-inline {',
    '-  label { display: inline }',
    '+  span { display: inline !important }',
  ].join('\n');
  await createReplyHandler().handle({
    ...ctx,
    command,
    workspace: new FakeWorkspace({ diff }),
    harness: testHarnessPack({
      files: { 'prompts/intent.md': 'classify', 'prompts/assistant.md': TEMPLATE },
    }),
  });
  const prompt = llm.tasks[1]?.messages[1]?.content ?? '';
  const [dialogue, fullDiff] = prompt.split('\n\n# Unified diff\n');
  assert.ok(dialogue);
  assert.match(dialogue, /@mira предложи своё исправление/);
  assert.match(
    dialogue,
    /Original discussion.*\.el-switch__core.*Current diff.*span \{ display: inline !important.*Only in forms\?/s,
  );
  assert.doesNotMatch(dialogue, /unrelated/);
  assert.ok(fullDiff?.startsWith(diff));
});

void test('reply renders a root channel as chat.kind', async () => {
  const { ctx, llm } = harness({ steps: ['Answer'], channel: 'root' });
  await createReplyHandler().handle(ctx);
  const user = userContent(llm);
  assert.equal(user.startsWith('K=root U=Why?'), true);
});

void test('reply inserts the CI section between the diff and the rules', async () => {
  const ci: CiContext = {
    status: 'red',
    failures: [{ jobName: 'test', status: 'failed', excerpt: 'boom' }],
  };
  const { ctx, llm } = harness({ steps: ['Because.'], ci });
  await createReplyHandler().handle(ctx);
  const user = userContent(llm);
  assert.equal(
    user,
    'K=thread U=Why? T=### Original discussion\n\n- **mira**\nFinding text\n\n# Unified diff\nDIFF\n\n# CI status\nred\n- test (failed)\n```\nboom\n```RULES',
  );
});

void test('an empty reply is a permanent output failure', async () => {
  const { ctx } = harness({ steps: [''] });
  await assert.rejects(createReplyHandler().handle(ctx), (error: unknown) => {
    assert.ok(error instanceof HandlerFailure);
    assert.deepEqual(error.failure, {
      class: 'permanent',
      code: 'output',
      message: 'LLM assistant reply was empty',
    });
    return true;
  });
});
