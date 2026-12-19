/** Generic OpenAI runner: contract suite plus request shape, JSON fallback, and tools. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isPresent } from '../../../shared/lib/guards/index.ts';
import { LlmError, type LlmTask } from '../../../worker/ports/llm.ts';
import type { WorkerToolCatalog, WorkerToolDefinition } from '../../../worker/ports/tools.ts';
import type { FakeReply } from '../contract/index.ts';
import { chatReply, errorReply, OpenAiFake, runLlmContractSuite } from '../contract/index.ts';
import type { SecretSource } from '../secret-source.ts';
import { createOpenAiRunner } from './create-open-ai-runner.ts';
import { MAX_TOOL_ROUNDS } from './max-tool-rounds.ts';
import { TOOL_RESULT_MAX } from './tool-result-max.ts';

const BASE_URL = 'https://llm.test/v1';
const SECRET = 'sk-secret-1';

function task(overrides: Partial<LlmTask> = {}): LlmTask {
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

function jsonTask(): LlmTask {
  return task({ output: { type: 'json', schemaName: 'contract' } });
}

function keySource(read: () => string): SecretSource {
  return { read };
}

function runnerFor(fake: OpenAiFake, apiKey: SecretSource = keySource(() => SECRET)) {
  return createOpenAiRunner({
    baseUrl: BASE_URL,
    apiKey,
    fetch: fake.fetch,
  });
}

function repliesFor(scenario: string): FakeReply[] {
  switch (scenario) {
    case 'text-ok': {
      return [chatReply('hello')];
    }
    case 'json-ok': {
      return [chatReply('{"ok":true}')];
    }
    case 'usage': {
      return [
        chatReply('x', { usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 } }),
      ];
    }
    case 'auth-401': {
      return [errorReply(401, 'bad key')];
    }
    case 'rate-limit-429': {
      return [errorReply(429, 'slow down')];
    }
    case 'server-500': {
      return [errorReply(500, 'oops')];
    }
    case 'deadline': {
      return [{ status: 200, body: {}, hang: true }];
    }
    case 'pre-aborted': {
      return [];
    }
    case 'secret-in-error': {
      return [errorReply(500, `leaked ${SECRET}`)];
    }
    default: {
      throw new Error(`unknown contract scenario: ${scenario}`);
    }
  }
}

runLlmContractSuite('openai', {
  async setup(scenario) {
    const fake = new OpenAiFake(repliesFor(scenario));
    return {
      runner: runnerFor(fake),
      secret: SECRET,
      requestCount: () => fake.requests.length,
    };
  },
});

function bodyOf(fake: OpenAiFake, index: number): Record<string, unknown> {
  const request = fake.requests[index];
  assert.ok(request);
  return request.body;
}

function messagesOf(body: Record<string, unknown>): unknown[] {
  const messages = body['messages'];
  assert.ok(Array.isArray(messages));
  return messages;
}

interface RecordedCall {
  name: string;
  args: unknown;
}

function catalog(
  tool: WorkerToolDefinition,
  call: (args: unknown) => string | Promise<string>,
  calls: RecordedCall[] = [],
): WorkerToolCatalog {
  return {
    list: () => [tool],
    async call(name, args) {
      calls.push({ name, args });
      return call(args);
    },
  };
}

const GET_TASK: WorkerToolDefinition = {
  name: 'get_task',
  description: 'Read a task',
  inputSchema: { type: 'object', properties: { id: { type: 'number' } } },
};

test('text request posts chat completions with the bearer key and no tools', async () => {
  const fake = new OpenAiFake([chatReply('hello')]);
  const outcome = await runnerFor(fake).run(task());
  assert.equal(outcome.text, 'hello');
  assert.equal(fake.requests.length, 1);
  const request = fake.requests[0];
  assert.ok(request);
  assert.equal(request.url, `${BASE_URL}/chat/completions`);
  assert.equal(request.method, 'POST');
  assert.equal(request.headers['authorization'], `Bearer ${SECRET}`);
  const body = request.body;
  assert.equal(body['model'], 'contract-model');
  assert.deepEqual(body['messages'], [
    { role: 'system', content: 'sys' },
    { role: 'user', content: 'hi' },
  ]);
  assert.equal('response_format' in body, false);
  assert.equal('tools' in body, false);
});

test('each run reads the secret source again', async () => {
  const keys = ['k1', 'k2'];
  let index = 0;
  const fake = new OpenAiFake([chatReply('one'), chatReply('two')]);
  const runner = runnerFor(
    fake,
    keySource(() => {
      const key = keys[index];
      index += 1;
      if (!isPresent(key))
        throw new Error('no key left');
      return key;
    }),
  );
  await runner.run(task());
  await runner.run(task());
  assert.equal(fake.requests[0]?.headers['authorization'], 'Bearer k1');
  assert.equal(fake.requests[1]?.headers['authorization'], 'Bearer k2');
});

test('json output sends response_format json_object', async () => {
  const fake = new OpenAiFake([chatReply('{"ok":true}')]);
  await runnerFor(fake).run(jsonTask());
  assert.deepEqual(bodyOf(fake, 0)['response_format'], { type: 'json_object' });
});

test('a 400 that mentions response_format is retried once without it', async () => {
  const fake = new OpenAiFake([
    errorReply(400, 'Unrecognized request argument: response_format'),
    chatReply('{"a":1}'),
  ]);
  const outcome = await runnerFor(fake).run(jsonTask());
  assert.equal(outcome.text, '{"a":1}');
  assert.equal(fake.requests.length, 2);
  assert.deepEqual(bodyOf(fake, 0)['response_format'], { type: 'json_object' });
  assert.equal('response_format' in bodyOf(fake, 1), false);
});

test('a 400 that does not mention response_format is output and is not retried', async () => {
  const fake = new OpenAiFake([errorReply(400, 'bad payload')]);
  await assert.rejects(
    () => runnerFor(fake).run(jsonTask()),
    (error: unknown) => {
      assert.ok(error instanceof LlmError);
      assert.equal(error.code, 'output');
      assert.equal(error.status, 400);
      return true;
    },
  );
  assert.equal(fake.requests.length, 1);
});

test('one tool round echoes the call and returns the final text', async () => {
  const calls: RecordedCall[] = [];
  const tools = catalog(GET_TASK, () => 'task body', calls);
  const fake = new OpenAiFake([
    chatReply('', { toolCalls: [{ id: 'c1', name: 'get_task', arguments: '{"id":1}' }] }),
    chatReply('final'),
  ]);
  const outcome = await runnerFor(fake).run(task({ tools }));
  assert.equal(outcome.text, 'final');
  assert.deepEqual(bodyOf(fake, 0)['tools'], [
    {
      type: 'function',
      function: {
        name: 'get_task',
        description: 'Read a task',
        parameters: GET_TASK.inputSchema,
      },
    },
  ]);
  const second = messagesOf(bodyOf(fake, 1));
  assert.deepEqual(second.slice(-2), [
    {
      role: 'assistant',
      content: null,
      tool_calls: [
        {
          id: 'c1',
          type: 'function',
          function: { name: 'get_task', arguments: '{"id":1}' },
        },
      ],
    },
    { role: 'tool', tool_call_id: 'c1', content: 'task body' },
  ]);
  assert.deepEqual(calls, [{ name: 'get_task', args: { id: 1 } }]);
});

test('tool arguments that are not JSON are reported back to the model', async () => {
  const calls: RecordedCall[] = [];
  const tools = catalog(GET_TASK, () => 'unused', calls);
  const fake = new OpenAiFake([
    chatReply('', { toolCalls: [{ id: 'c1', name: 'get_task', arguments: '{not' }] }),
    chatReply('after'),
  ]);
  const outcome = await runnerFor(fake).run(task({ tools }));
  assert.equal(outcome.text, 'after');
  const second = messagesOf(bodyOf(fake, 1));
  const toolMessage = second.at(-1);
  assert.deepEqual(toolMessage, {
    role: 'tool',
    tool_call_id: 'c1',
    content: 'Tool error: arguments are not JSON',
  });
  assert.deepEqual(calls, []);
});

test('a thrown tool error is redacted', async () => {
  const tools = catalog(GET_TASK, () => {
    throw new Error(`denied ${SECRET}`);
  });
  const fake = new OpenAiFake([
    chatReply('', { toolCalls: [{ id: 'c1', name: 'get_task', arguments: '{}' }] }),
    chatReply('after'),
  ]);
  await runnerFor(fake).run(task({ tools }));
  const toolMessage = messagesOf(bodyOf(fake, 1)).at(-1);
  assert.deepEqual(toolMessage, {
    role: 'tool',
    tool_call_id: 'c1',
    content: 'Tool error: denied ***',
  });
});

test('tool results are truncated to 32 KiB', async () => {
  const tools = catalog(GET_TASK, () => 'y'.repeat(40_000));
  const fake = new OpenAiFake([
    chatReply('', { toolCalls: [{ id: 'c1', name: 'get_task', arguments: '{}' }] }),
    chatReply('after'),
  ]);
  await runnerFor(fake).run(task({ tools }));
  const toolMessage = messagesOf(bodyOf(fake, 1)).at(-1);
  assert.ok(toolMessage && typeof toolMessage === 'object');
  const content = (toolMessage as Record<string, unknown>)['content'];
  if (typeof content !== 'string')
    assert.fail('tool content should be a string');
  assert.equal(content.length, TOOL_RESULT_MAX);
  assert.equal(content.length, 32_768);
});

test('nine tool rounds reject after the eighth', async () => {
  const tools = catalog(GET_TASK, () => 'ok');
  const replies = Array.from({ length: 9 }, (_, index) =>
    chatReply('', {
      toolCalls: [{ id: `c${String(index)}`, name: 'get_task', arguments: '{}' }],
    }),
  );
  const fake = new OpenAiFake(replies);
  await assert.rejects(
    () => runnerFor(fake).run(task({ tools })),
    (error: unknown) => {
      assert.ok(error instanceof LlmError);
      assert.equal(error.code, 'output');
      assert.equal(error.message, `LLM tool calls exceeded ${String(MAX_TOOL_ROUNDS)} rounds`);
      return true;
    },
  );
  assert.equal(fake.requests.length, 9);
});

test('tool calls without a catalog are output', async () => {
  const fake = new OpenAiFake([
    chatReply('', { toolCalls: [{ id: 'c1', name: 'get_task', arguments: '{}' }] }),
  ]);
  await assert.rejects(
    () => runnerFor(fake).run(task()),
    (error: unknown) => {
      assert.ok(error instanceof LlmError);
      assert.equal(error.code, 'output');
      assert.equal(error.message, 'LLM returned tool calls but no tools are configured');
      return true;
    },
  );
});

test('a refusal is refused', async () => {
  const fake = new OpenAiFake([chatReply('', { refusal: 'no' })]);
  await assert.rejects(
    () => runnerFor(fake).run(task()),
    (error: unknown) => {
      assert.ok(error instanceof LlmError);
      assert.equal(error.code, 'refused');
      assert.equal(error.message, 'LLM rejected model: status code 200');
      return true;
    },
  );
});

test('an empty choice list is output', async () => {
  const fake = new OpenAiFake([{ status: 200, body: { choices: [] } }]);
  await assert.rejects(
    () => runnerFor(fake).run(task()),
    (error: unknown) => {
      assert.ok(error instanceof LlmError);
      assert.equal(error.code, 'output');
      assert.equal(error.message, 'LLM response has no choices');
      return true;
    },
  );
});

test('array content joins text parts the way the legacy engine does', async () => {
  const fake = new OpenAiFake([
    {
      status: 200,
      body: {
        choices: [
          {
            message: {
              role: 'assistant',
              content: [
                { type: 'text', text: 'a' },
                { type: 'text', text: 'b' },
              ],
            },
          },
        ],
      },
    },
  ]);
  const outcome = await runnerFor(fake).run(task());
  assert.equal(outcome.text, 'ab');
});

test('usage is summed across the tool round', async () => {
  const tools = catalog(GET_TASK, () => 'task body');
  const fake = new OpenAiFake([
    chatReply('', {
      usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 },
      toolCalls: [{ id: 'c1', name: 'get_task', arguments: '{"id":1}' }],
    }),
    chatReply('final', { usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }),
  ]);
  const outcome = await runnerFor(fake).run(task({ tools }));
  assert.equal(outcome.text, 'final');
  assert.deepEqual(outcome.usage, { inputTokens: 12, outputTokens: 8, totalTokens: 20 });
});

test('runner identity is the openai SDK', () => {
  const runner = createOpenAiRunner({
    baseUrl: BASE_URL,
    apiKey: keySource(() => SECRET),
  });
  assert.equal(runner.name, 'openai');
  assert.equal(runner.version, '7.74.1');
  assert.deepEqual(runner.capabilities, { workspace: false, jsonSchema: false, tools: true });
});

test('maxRetries 0 does not repeat a 500', async () => {
  const fake = new OpenAiFake([errorReply(500, 'oops')]);
  await assert.rejects(
    () => runnerFor(fake).run(task()),
    (error: unknown) => {
      assert.ok(error instanceof LlmError);
      assert.equal(error.code, 'network');
      return true;
    },
  );
  assert.equal(fake.requests.length, 1);
});

test('an already aborted signal does not send a request', async () => {
  const controller = new AbortController();
  controller.abort();
  const fake = new OpenAiFake([]);
  await assert.rejects(
    () => runnerFor(fake).run(task({ signal: controller.signal })),
    (error: unknown) => {
      assert.ok(error instanceof LlmError);
      assert.equal(error.code, 'aborted');
      assert.equal(error.message, 'request aborted before start');
      return true;
    },
  );
  assert.equal(fake.requests.length, 0);
});
