/** Anthropic tool loop over WorkerToolCatalog. No network. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { LlmError, type LlmTask } from '../../../worker/ports/llm.ts';
import type { WorkerToolCatalog } from '../../../worker/ports/tools.ts';
import type { FakeReply } from '../contract/index.ts';
import { OpenAiFake } from '../contract/index.ts';
import type { AnthropicBlockFixture } from './anthropic-block-fixture.ts';
import { createAnthropicRunner } from './create-anthropic-runner.ts';
import { messageReply } from './message-reply.ts';

const SECRET = 'sk-ant-secret-1';

function baseTask(overrides: Partial<LlmTask> = {}): LlmTask {
  return {
    model: 'contract-model',
    messages: [
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'hi' },
    ],
    output: { type: 'text' },
    signal: new AbortController().signal,
    deadlineAt: new Date(Date.now() + 30_000),
    ...overrides,
  };
}

const SCHEMA = { type: 'object', properties: { ok: { type: 'boolean' } } };

interface RecordedCall {
  name: string;
  args: unknown;
}

function catalog(impl: (name: string, args: unknown) => string | Promise<string>): {
  calls: RecordedCall[];
  list: WorkerToolCatalog['list'];
  call: WorkerToolCatalog['call'];
} {
  const calls: RecordedCall[] = [];
  return {
    calls,
    list: () => [
      {
        name: 'get_task',
        description: 'Get a task',
        inputSchema: { type: 'object', properties: { id: { type: 'number' } } },
      },
    ],
    async call(name, args) {
      calls.push({ name, args });
      return impl(name, args);
    },
  };
}

function useTool(id: string, input: unknown = { id: 1 }): AnthropicBlockFixture {
  return { type: 'tool_use', id, name: 'get_task', input };
}

function make(replies: FakeReply[], taskOverrides: Partial<LlmTask> = {}) {
  const fake = new OpenAiFake(replies);
  const runner = createAnthropicRunner({
    baseUrl: 'https://api.anthropic.test',
    apiKey: { read: () => SECRET },
    fetch: fake.fetch,
  });
  return { fake, runner, task: baseTask(taskOverrides) };
}

function bodyAt(fake: OpenAiFake, index: number): Record<string, unknown> {
  const request = fake.requests[index];
  assert.ok(request);
  return request.body;
}

async function expectError(
  run: Promise<unknown>,
  code: LlmError['code'],
  message: string,
): Promise<void> {
  const error = await run.then(
    () => {
      throw new Error('expected LlmError');
    },
    (caught: unknown) => caught,
  );
  assert.ok(error instanceof LlmError);
  assert.equal(error.code, code);
  assert.equal(error.message, message);
}

test('one tool round echoes the assistant turn and returns the final text', async () => {
  const firstContent: AnthropicBlockFixture[] = [
    { type: 'text', text: 'Let me check.' },
    useTool('toolu_1'),
  ];
  const tools = catalog(() => 'task body');
  const { fake, runner, task } = make(
    [messageReply(firstContent, { stopReason: 'tool_use' }), messageReply('final')],
    { tools },
  );
  const outcome = await runner.run(task);
  assert.equal(outcome.text, 'final');
  assert.equal(outcome.text.includes('Let me check.'), false);
  const first = bodyAt(fake, 0);
  assert.deepEqual(first['tools'], [
    {
      name: 'get_task',
      description: 'Get a task',
      input_schema: { type: 'object', properties: { id: { type: 'number' } } },
    },
  ]);
  assert.equal('tool_choice' in first, false);
  assert.deepEqual(bodyAt(fake, 1)['messages'], [
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: firstContent },
    {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'task body' }],
    },
  ]);
  assert.deepEqual(tools.calls, [{ name: 'get_task', args: { id: 1 } }]);
});

test('two tool calls in one response share one user message', async () => {
  const tools = catalog((_name, args) => {
    const id = typeof args === 'object' && args !== null && 'id' in args
      ? String(args.id)
      : '';
    return `body ${id}`;
  });
  const { fake, runner, task } = make(
    [
      messageReply([useTool('toolu_1', { id: 1 }), useTool('toolu_2', { id: 2 })], {
        stopReason: 'tool_use',
      }),
      messageReply('done'),
    ],
    { tools },
  );
  await runner.run(task);
  const messages = bodyAt(fake, 1)['messages'];
  assert.ok(Array.isArray(messages));
  const last = messages.at(-1);
  assert.deepEqual(last, {
    role: 'user',
    content: [
      { type: 'tool_result', tool_use_id: 'toolu_1', content: 'body 1' },
      { type: 'tool_result', tool_use_id: 'toolu_2', content: 'body 2' },
    ],
  });
  assert.deepEqual(tools.calls, [
    { name: 'get_task', args: { id: 1 } },
    { name: 'get_task', args: { id: 2 } },
  ]);
});

test('a thrown tool error is redacted and marked is_error', async () => {
  const tools = catalog(() => {
    throw new Error(`denied ${SECRET}`);
  });
  const { fake, runner, task } = make(
    [messageReply([useTool('toolu_1')], { stopReason: 'tool_use' }), messageReply('after')],
    { tools },
  );
  await runner.run(task);
  const messages = bodyAt(fake, 1)['messages'];
  assert.ok(Array.isArray(messages));
  const last = messages.at(-1) as { content: unknown };
  assert.deepEqual(last.content, [
    {
      type: 'tool_result',
      tool_use_id: 'toolu_1',
      content: 'Tool error: denied ***',
      is_error: true,
    },
  ]);
});

test('a tool result is capped at 32 KiB', async () => {
  const tools = catalog(() => 'a'.repeat(40_000));
  const { fake, runner, task } = make(
    [messageReply([useTool('toolu_1')], { stopReason: 'tool_use' }), messageReply('after')],
    { tools },
  );
  await runner.run(task);
  const messages = bodyAt(fake, 1)['messages'];
  assert.ok(Array.isArray(messages));
  const last = messages.at(-1) as {
    content: Array<{ content: string }>;
  };
  const block = last.content.at(0);
  assert.ok(block);
  assert.equal(block.content.length, 32_768);
});

test('the ninth tool round is rejected after eight catalog calls', async () => {
  const tools = catalog(() => 'ok');
  const replies = Array.from({ length: 9 }, (_, index) =>
    messageReply([useTool(`toolu_${String(index)}`)], { stopReason: 'tool_use' }),
  );
  const { fake, runner, task } = make(replies, { tools });
  await expectError(runner.run(task), 'output', 'LLM tool calls exceeded 8 rounds');
  assert.equal(fake.requests.length, 9);
  assert.equal(tools.calls.length, 8);
});

test('tool use without tools configured does not send tools', async () => {
  const reply = messageReply([useTool('toolu_1')], { stopReason: 'tool_use' });
  const bare = make([reply]);
  await expectError(
    bare.runner.run(bare.task),
    'output',
    'LLM returned tool calls but no tools are configured',
  );
  assert.equal(bare.fake.requests.length, 1);
  assert.equal('tools' in bodyAt(bare.fake, 0), false);

  const empty = catalog(() => 'x');
  empty.list = () => [];
  const listed = make([reply], { tools: empty });
  await expectError(
    listed.runner.run(listed.task),
    'output',
    'LLM returned tool calls but no tools are configured',
  );
  assert.equal('tools' in bodyAt(listed.fake, 0), false);
});

test('usage is summed across the tool round', async () => {
  const tools = catalog(() => 'task body');
  const { runner, task } = make(
    [
      messageReply([useTool('toolu_1')], {
        stopReason: 'tool_use',
        usage: { input_tokens: 11, output_tokens: 7 },
      }),
      messageReply('final', { usage: { input_tokens: 1, output_tokens: 1 } }),
    ],
    { tools },
  );
  const outcome = await runner.run(task);
  assert.deepEqual(outcome.usage, { inputTokens: 12, outputTokens: 8, totalTokens: 20 });
});

test('a truncated tool call does not run the catalog', async () => {
  const tools = catalog(() => 'task body');
  const { runner, task } = make(
    [messageReply([useTool('toolu_1')], { stopReason: 'max_tokens' })],
    { tools },
  );
  await expectError(runner.run(task), 'truncated', 'LLM output truncated: stop_reason max_tokens');
  assert.deepEqual(tools.calls, []);
});

test('aborting during a tool stops before the next request', async () => {
  const controller = new AbortController();
  const tools = catalog(() => {
    controller.abort();
    return 'x';
  });
  const { fake, runner, task } = make(
    [messageReply([useTool('toolu_1')], { stopReason: 'tool_use' }), messageReply('final')],
    { tools, signal: controller.signal },
  );
  const error = await runner.run(task).then(
    () => {
      throw new Error('expected LlmError');
    },
    (caught: unknown) => caught,
  );
  assert.ok(error instanceof LlmError);
  assert.equal(error.code, 'aborted');
  assert.equal(fake.requests.length, 1);
});

test('structured output stays on across tool rounds', async () => {
  const tools = catalog(() => 'task body');
  const { fake, runner, task } = make(
    [messageReply([useTool('toolu_1')], { stopReason: 'tool_use' }), messageReply('{"ok":true}')],
    { tools, output: { type: 'json', schemaName: 'review', schema: SCHEMA } },
  );
  await runner.run(task);
  const expected = { format: { type: 'json_schema', schema: SCHEMA } };
  assert.deepEqual(bodyAt(fake, 0)['output_config'], expected);
  assert.deepEqual(bodyAt(fake, 1)['output_config'], expected);
});
