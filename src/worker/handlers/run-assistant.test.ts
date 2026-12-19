/** Shared assistant prompt: one text call, tool system prompt. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sampleDescribeCommand } from '../../contracts/worker/fixtures.ts';
import type { DescribeCommand, TokenUsage } from '../../contracts/worker/index.ts';
import { isPresent } from '../../shared/lib/guards/index.ts';
import { LlmError, type LlmCapabilities, type WorkerToolCatalog } from '../ports/index.ts';
import type { HandlerContext } from '../runtime/index.ts';
import { promptMrView } from '../shared/index.ts';
import {
  FakeClock,
  FakeLlmRunner,
  FakeWorkspace,
  TEST_HARNESS_FILES,
  silentLogger,
  testHarnessPack,
  type FakeLlmStep,
} from '../testing/index.ts';
import { renderAssistantPrompt } from './render-assistant-prompt.ts';
import { runAssistant } from './run-assistant.ts';
import type { AssistantPromptInput } from './types.ts';

const TEMPLATE = 'K={{chat.kind}} U={{chat.user_message}} T={{chat.thread}} M={{mr.title}}';

interface HarnessOptions {
  steps?: FakeLlmStep[];
  capabilities?: Partial<LlmCapabilities>;
  usage?: TokenUsage;
  tools?: WorkerToolCatalog;
  diff?: string;
  rules?: string;
  template?: string;
  params?: Readonly<Record<string, unknown>>;
}

function harness(options: HarnessOptions = {}): {
  ctx: HandlerContext<DescribeCommand>;
  llm: FakeLlmRunner;
} {
  const command = sampleDescribeCommand();
  const llm = new FakeLlmRunner(options.steps ?? [], {
    ...(isPresent(options.capabilities)
      ? { capabilities: options.capabilities }
      : {}),
    ...(isPresent(options.usage)
      ? { usage: options.usage }
      : {}),
  });
  const ctx: HandlerContext<DescribeCommand> = {
    command,
    workspace: new FakeWorkspace({ diff: options.diff ?? 'D', rules: options.rules ?? 'R' }),
    llm,
    harness: testHarnessPack({
      files: { 'prompts/assistant.md': options.template ?? TEMPLATE },
      ...(isPresent(options.params)
        ? { params: options.params }
        : {}),
    }),
    tools: options.tools,
    signal: new AbortController().signal,
    deadlineAt: new Date(Date.now() + 60_000),
    logger: silentLogger,
    clock: new FakeClock(),
  };
  return { ctx, llm };
}

const emptyThread: AssistantPromptInput = {
  chatKind: 'thread',
  userMessage: 'why?',
  thread: [],
};

void test('runAssistant trims the reply and appends the diff, tail, and rules', async () => {
  const { ctx, llm } = harness({ steps: ['  answer  '] });
  const result = await runAssistant(ctx, emptyThread, 'X');
  const task = llm.tasks[0];

  assert.equal(result.text, 'answer');
  assert.equal(result.harnessRevision, 'test@00000000');
  assert.equal(llm.tasks.length, 1);
  assert.ok(task);
  assert.deepEqual(task.output, { type: 'text' });
  assert.equal(task.messages[0]?.content, TEST_HARNESS_FILES['system/assistant.md']);
  assert.ok(task.messages[1]?.content.endsWith(`\n\n# Unified diff\nD${'X'}R`));
});

void test('usable tools switch the system prompt and are attached to the task', async () => {
  const tools: WorkerToolCatalog = {
    list: () => [{ name: 'lookup', description: 'Look up', inputSchema: { type: 'object' } }],
    call: () => Promise.resolve('ok'),
  };
  const { ctx, llm } = harness({ steps: ['ok'], capabilities: { tools: true }, tools });
  await runAssistant(ctx, { chatKind: 'root', userMessage: 'hi', thread: [] }, '');
  const task = llm.tasks[0];

  assert.ok(task);
  assert.equal(task.messages[0]?.content, TEST_HARNESS_FILES['system/assistant-tools.md']);
  assert.equal(task.tools, tools);
});

void test('an LlmError from the runner propagates unchanged', async () => {
  const error = new LlmError('auth', 'bad key');
  const { ctx, llm } = harness({ steps: [error] });
  await assert.rejects(runAssistant(ctx, emptyThread, ''), (thrown: unknown) => thrown === error);
  assert.equal(llm.tasks.length, 1);
});

void test('runAssistant passes non-empty pack params on the task', async () => {
  const { ctx, llm } = harness({ steps: ['ok'], params: { temperature: 0.1 } });
  await runAssistant(ctx, emptyThread, '');
  const task = llm.tasks[0];
  assert.ok(task);
  assert.deepEqual(task.params, { temperature: 0.1 });
});

void test('runAssistant omits params when the pack sets none', async () => {
  const { ctx, llm } = harness({ steps: ['ok'] });
  await runAssistant(ctx, emptyThread, '');
  const task = llm.tasks[0];
  assert.ok(task);
  assert.equal(Object.hasOwn(task, 'params'), false);
});

void test('runAssistant renders the pack assistant prompt and system text', async () => {
  const command = sampleDescribeCommand();
  const llm = new FakeLlmRunner(['ok']);
  const ctx: HandlerContext<DescribeCommand> = {
    command,
    workspace: new FakeWorkspace({ diff: 'D', rules: 'R' }),
    llm,
    harness: testHarnessPack(),
    tools: undefined,
    signal: new AbortController().signal,
    deadlineAt: new Date(Date.now() + 60_000),
    logger: silentLogger,
    clock: new FakeClock(),
  };
  await runAssistant(ctx, emptyThread, '');
  const task = llm.tasks[0];
  assert.ok(task);
  assert.equal(task.messages[0]?.content, TEST_HARNESS_FILES['system/assistant.md']);
  const rendered = renderAssistantPrompt(
    TEST_HARNESS_FILES['prompts/assistant.md'],
    promptMrView(command, undefined),
    emptyThread,
    command.policy.ignoredGlobs,
  );
  assert.ok(task.messages[1]?.content.startsWith(rendered));
});
