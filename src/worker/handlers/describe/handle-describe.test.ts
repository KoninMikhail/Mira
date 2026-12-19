/** Describe handler: rewritten description, fence stripping, empty output. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sampleDescribeCommand } from '../../../contracts/worker/fixtures.ts';
import type { DescribeCommand, ThreadMessage } from '../../../contracts/worker/index.ts';
import { HandlerFailure, type HandlerContext } from '../../runtime/index.ts';
import {
  FakeClock,
  FakeLlmRunner,
  testHarnessPack,
  FakeWorkspace,
  silentLogger,
  type FakeLlmStep,
} from '../../testing/index.ts';
import { createDescribeHandler } from './handle-describe.ts';

const TEMPLATE = 'K={{chat.kind}} U={{chat.user_message}} T={{chat.thread}}';

function harness(options: { steps?: FakeLlmStep[]; thread?: ThreadMessage[] } = {}): {
  ctx: HandlerContext<DescribeCommand>;
  llm: FakeLlmRunner;
} {
  const base = sampleDescribeCommand();
  const command: DescribeCommand = {
    ...base,
    payload: {
      ...base.payload,
      thread: options.thread ?? base.payload.thread,
    },
  };
  const llm = new FakeLlmRunner(options.steps ?? []);
  const ctx: HandlerContext<DescribeCommand> = {
    command,
    workspace: new FakeWorkspace({ diff: 'D', rules: 'R' }),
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

function userContent(ctx: HandlerContext<DescribeCommand>, llm: FakeLlmRunner): string {
  const task = llm.tasks[0];
  assert.ok(task);
  const content = task.messages[1]?.content;
  assert.equal(task.messages.length, 2);
  assert.ok(content);
  assert.equal(ctx.command.kind, 'describe');
  return content;
}

void test('describe returns the rewritten description and renders the chat placeholders', async () => {
  const handler = createDescribeHandler();
  const { ctx, llm } = harness({ steps: ['New description'] });
  const result = await handler.handle(ctx);
  const user = userContent(ctx, llm);

  assert.equal(handler.kind, 'describe');
  assert.equal(handler.needsWorkspace, true);
  assert.deepEqual(result.output, { description: 'New description' });
  assert.deepEqual(result.degradations, []);
  assert.ok(user.includes('K=rewrite-description'));
  assert.ok(user.includes('U=@mira describe'));
  assert.equal(ctx.command.payload.request.body, '@mira describe');
});

void test('describe strips a wrapping markdown fence', async () => {
  const { ctx } = harness({ steps: ['```markdown\n# Title\nBody\n```'] });
  const result = await createDescribeHandler().handle(ctx);
  assert.deepEqual(result.output, { description: '# Title\nBody' });
});

void test('a whitespace reply is a permanent empty-output failure', async () => {
  const { ctx } = harness({ steps: ['   '] });
  await assert.rejects(createDescribeHandler().handle(ctx), (error: unknown) => {
    assert.ok(error instanceof HandlerFailure);
    assert.deepEqual(error.failure, {
      class: 'permanent',
      code: 'output',
      message: 'LLM assistant reply was empty',
    });
    return true;
  });
});

void test('an empty fenced reply is a permanent rewritten-description failure', async () => {
  const { ctx } = harness({ steps: ['```\n\n```'] });
  await assert.rejects(createDescribeHandler().handle(ctx), (error: unknown) => {
    assert.ok(error instanceof HandlerFailure);
    assert.deepEqual(error.failure, {
      class: 'permanent',
      code: 'output',
      message: 'rewritten description was empty',
    });
    return true;
  });
});

void test('describe passes the thread into the prompt', async () => {
  const { ctx, llm } = harness({
    steps: ['New description'],
    thread: [{ role: 'mira', body: 'prev' }],
  });
  await createDescribeHandler().handle(ctx);
  const user = userContent(ctx, llm);
  assert.ok(user.includes('- **mira**\nprev'));
});
