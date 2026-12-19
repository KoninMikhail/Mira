/** Anthropic runner without tools: contract suite, request shape, and stop reasons. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isPresent } from '../../../shared/lib/guards/index.ts';
import { LlmError, type LlmTask } from '../../../worker/ports/llm.ts';
import type { ContractScenario, FakeReply } from '../contract/index.ts';
import { OpenAiFake, runLlmContractSuite } from '../contract/index.ts';
import type { SecretSource } from '../secret-source.ts';
import { anthropicErrorReply } from './anthropic-error-reply.ts';
import { ANTHROPIC_MAX_TOKENS } from './anthropic-max-tokens.ts';
import type { AnthropicRunnerOptions } from './anthropic-runner-options.ts';
import { createAnthropicRunner } from './create-anthropic-runner.ts';
import { messageReply } from './message-reply.ts';

const SECRET = 'sk-ant-secret-1';
const BASE_URL = 'https://api.anthropic.test';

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

function schemaTask(): LlmTask {
  return baseTask({
    output: {
      type: 'json',
      schemaName: 'review',
      schema: { type: 'object', properties: { ok: { type: 'boolean' } } },
    },
  });
}

function keySource(read: () => string): SecretSource {
  return { read };
}

function make(
  replies: FakeReply[],
  options?: Partial<AnthropicRunnerOptions> & { omitBaseUrl?: boolean },
) {
  const fake = new OpenAiFake(replies);
  const baseUrl = options?.omitBaseUrl
    ? {}
    : { baseUrl: options?.baseUrl ?? BASE_URL };
  const runner = createAnthropicRunner({
    apiKey: options?.apiKey ?? keySource(() => SECRET),
    fetch: fake.fetch,
    ...baseUrl,
  });
  return { fake, runner };
}

function repliesFor(scenario: ContractScenario): FakeReply[] {
  switch (scenario) {
    case 'text-ok': {
      return [messageReply('hello')];
    }
    case 'json-ok': {
      return [messageReply('{"ok":true}')];
    }
    case 'usage': {
      return [messageReply('x', { usage: { input_tokens: 11, output_tokens: 7 } })];
    }
    case 'auth-401': {
      return [anthropicErrorReply(401, 'invalid x-api-key', 'authentication_error')];
    }
    case 'rate-limit-429': {
      return [anthropicErrorReply(429, 'slow down', 'rate_limit_error')];
    }
    case 'server-500': {
      return [anthropicErrorReply(500, 'oops')];
    }
    case 'deadline': {
      return [{ status: 200, body: {}, hang: true }];
    }
    case 'pre-aborted': {
      return [];
    }
    case 'secret-in-error': {
      return [anthropicErrorReply(500, `leaked ${SECRET}`)];
    }
    default: {
      const unexpected: never = scenario;
      throw new Error(`unknown contract scenario: ${String(unexpected)}`);
    }
  }
}

runLlmContractSuite('anthropic', {
  async setup(scenario) {
    const fake = new OpenAiFake(repliesFor(scenario));
    const runner = createAnthropicRunner({
      baseUrl: BASE_URL,
      apiKey: keySource(() => SECRET),
      fetch: fake.fetch,
    });
    return {
      runner,
      secret: SECRET,
      requestCount: () => fake.requests.length,
    };
  },
});

function requestAt(fake: OpenAiFake, index: number) {
  const request = fake.requests[index];
  assert.ok(request);
  return request;
}

function bodyAt(fake: OpenAiFake, index: number): Record<string, unknown> {
  return requestAt(fake, index).body;
}

async function rejectCode(
  run: () => Promise<unknown>,
  code: LlmError['code'],
  message?: string,
): Promise<void> {
  await assert.rejects(run, (error: unknown) => {
    assert.ok(error instanceof LlmError);
    assert.equal(error.code, code);
    if (isPresent(message))
      assert.equal(error.message, message);
    return true;
  });
}

test('request posts messages with the bearer key and no tools', async () => {
  const { fake, runner } = make([messageReply('hello')]);
  const outcome = await runner.run(baseTask());
  assert.equal(outcome.text, 'hello');
  assert.equal(fake.requests.length, 1);
  const request = requestAt(fake, 0);
  assert.equal(request.url, `${BASE_URL}/v1/messages`);
  assert.equal(request.method, 'POST');
  assert.equal(request.headers['authorization'], `Bearer ${SECRET}`);
  const versionHeader = request.headers['anthropic-version'];
  assert.equal(typeof versionHeader, 'string');
  assert.ok(versionHeader);
  const body = request.body;
  assert.deepEqual(Object.keys(body).sort(), ['max_tokens', 'messages', 'model', 'system']);
  assert.equal(body['model'], 'contract-model');
  assert.equal(body['max_tokens'], 32_000);
  assert.equal(body['system'], 'sys');
  assert.deepEqual(body['messages'], [{ role: 'user', content: 'hi' }]);
});

test('a trailing slash on the base URL is removed', async () => {
  const { fake, runner } = make([messageReply('hello')], { baseUrl: `${BASE_URL}/` });
  await runner.run(baseTask());
  assert.equal(requestAt(fake, 0).url, `${BASE_URL}/v1/messages`);
});

test('the default base URL ignores Anthropic environment variables', async () => {
  const previousBase = process.env['ANTHROPIC_BASE_URL'];
  const previousKey = process.env['ANTHROPIC_API_KEY'];
  process.env['ANTHROPIC_BASE_URL'] = 'https://wrong.test';
  process.env['ANTHROPIC_API_KEY'] = 'env-key';
  try {
    const { fake, runner } = make([messageReply('ok')], { omitBaseUrl: true });
    const outcome = await runner.run(baseTask());
    assert.equal(outcome.text, 'ok');
    const request = requestAt(fake, 0);
    assert.equal(request.url, 'https://api.anthropic.com/v1/messages');
    assert.equal(request.headers['authorization'], `Bearer ${SECRET}`);
  } finally {
    restoreEnv('ANTHROPIC_BASE_URL', previousBase);
    restoreEnv('ANTHROPIC_API_KEY', previousKey);
  }
});

test('system messages are joined and kept out of the messages array', async () => {
  const { fake, runner } = make([messageReply('ok')]);
  await runner.run(
    baseTask({
      messages: [
        { role: 'system', content: 'a' },
        { role: 'system', content: 'b' },
        { role: 'user', content: 'u' },
        { role: 'assistant', content: 'x' },
        { role: 'user', content: 'y' },
      ],
    }),
  );
  const body = bodyAt(fake, 0);
  assert.equal(body['system'], 'a\n\nb');
  assert.deepEqual(body['messages'], [
    { role: 'user', content: 'u' },
    { role: 'assistant', content: 'x' },
    { role: 'user', content: 'y' },
  ]);
});

test('a task with no system message omits the system key', async () => {
  const { fake, runner } = make([messageReply('ok')]);
  await runner.run(baseTask({ messages: [{ role: 'user', content: 'hi' }] }));
  assert.equal('system' in bodyAt(fake, 0), false);
});

test('only system messages fail before a request', async () => {
  const { fake, runner } = make([messageReply('ok')]);
  await rejectCode(
    () => runner.run(baseTask({ messages: [{ role: 'system', content: 'only' }] })),
    'internal',
    'LLM task has no user or assistant message',
  );
  assert.equal(fake.requests.length, 0);
});

test('each run reads the secret source again', async () => {
  const keys = ['k1', 'k2'];
  let index = 0;
  const { fake, runner } = make([messageReply('one'), messageReply('two')], {
    apiKey: keySource(() => {
      const key = keys[index];
      index += 1;
      if (!isPresent(key))
        throw new Error('no key left');
      return key;
    }),
  });
  await runner.run(baseTask());
  await runner.run(baseTask());
  assert.equal(requestAt(fake, 0).headers['authorization'], 'Bearer k1');
  assert.equal(requestAt(fake, 1).headers['authorization'], 'Bearer k2');
});

test('a key read failure is auth and sends no request', async () => {
  const { fake, runner } = make([messageReply('ok')], {
    apiKey: keySource(() => {
      throw new Error('WORKER_LLM_API_KEY is empty');
    }),
  });
  await rejectCode(
    () => runner.run(baseTask()),
    'auth',
    'LLM api key unavailable: WORKER_LLM_API_KEY is empty',
  );
  assert.equal(fake.requests.length, 0);
});

test('json output with a schema sends output_config', async () => {
  const { fake, runner } = make([messageReply('{"ok":true}')]);
  await runner.run(schemaTask());
  assert.deepEqual(bodyAt(fake, 0)['output_config'], {
    format: {
      type: 'json_schema',
      schema: { type: 'object', properties: { ok: { type: 'boolean' } } },
    },
  });
});

test('json output without a schema omits output_config and returns the text', async () => {
  const { fake, runner } = make([messageReply('{"ok":true}')]);
  const outcome = await runner.run(baseTask({ output: { type: 'json', schemaName: 'review' } }));
  assert.equal(outcome.text, '{"ok":true}');
  assert.equal('output_config' in bodyAt(fake, 0), false);
});

test('a 400 that mentions output_config is resent once without it', async () => {
  const { fake, runner } = make([
    anthropicErrorReply(
      400,
      'output_config.format: not supported for this model',
      'invalid_request_error',
    ),
    messageReply('{"a":1}'),
  ]);
  const outcome = await runner.run(schemaTask());
  assert.equal(outcome.text, '{"a":1}');
  assert.equal(fake.requests.length, 2);
  assert.equal('output_config' in bodyAt(fake, 1), false);
});

test('a 400 that does not mention output_config is output and is not retried', async () => {
  const { fake, runner } = make([
    anthropicErrorReply(400, 'messages: field required', 'invalid_request_error'),
  ]);
  await rejectCode(() => runner.run(schemaTask()), 'output');
  assert.equal(fake.requests.length, 1);
});

test('text blocks are joined and thinking blocks are skipped', async () => {
  const joined = make([
    messageReply([
      { type: 'thinking', thinking: 't', signature: 's' },
      { type: 'text', text: 'a' },
      { type: 'text', text: 'b' },
    ]),
  ]);
  const outcome = await joined.runner.run(baseTask());
  assert.equal(outcome.text, 'ab');

  const empty = make([messageReply([])]);
  const blank = await empty.runner.run(baseTask());
  assert.equal(blank.text, '');
});

test('a refusal stop reason is refused, with the category when it is a string', async () => {
  const named = make([
    messageReply('', {
      stopReason: 'refusal',
      stopDetails: { type: 'refusal', category: 'cyber', explanation: null },
    }),
  ]);
  await rejectCode(
    () => named.runner.run(baseTask()),
    'refused',
    'LLM refused the request: stop_reason refusal (category cyber)',
  );

  const unnamed = make([
    messageReply('', {
      stopReason: 'refusal',
      stopDetails: { type: 'refusal', category: null, explanation: null },
    }),
  ]);
  await rejectCode(
    () => unnamed.runner.run(baseTask()),
    'refused',
    'LLM refused the request: stop_reason refusal',
  );
});

test('max tokens and a full context window are truncated', async () => {
  const maxTokens = make([messageReply('partial', { stopReason: 'max_tokens' })]);
  await rejectCode(
    () => maxTokens.runner.run(baseTask()),
    'truncated',
    'LLM output truncated: stop_reason max_tokens',
  );

  const window = make([messageReply('', { stopReason: 'model_context_window_exceeded' })]);
  await rejectCode(
    () => window.runner.run(baseTask()),
    'truncated',
    'LLM output truncated: stop_reason model_context_window_exceeded',
  );
});

test('pause_turn is output and stop_sequence returns the text', async () => {
  const paused = make([messageReply('', { stopReason: 'pause_turn' })]);
  await rejectCode(
    () => paused.runner.run(baseTask()),
    'output',
    'LLM paused the turn: stop_reason pause_turn',
  );

  const stopped = make([messageReply('done', { stopReason: 'stop_sequence' })]);
  const outcome = await stopped.runner.run(baseTask());
  assert.equal(outcome.text, 'done');
});

test('a message with no content array is output', async () => {
  const { runner } = make([
    {
      status: 200,
      body: { type: 'message', role: 'assistant', content: null, stop_reason: 'end_turn' },
    },
  ]);
  await rejectCode(() => runner.run(baseTask()), 'output', 'LLM response has no content');
});

test('usage maps cache and thinking tokens and omits a missing usage object', async () => {
  const full = make([
    messageReply('x', {
      usage: {
        input_tokens: 10,
        output_tokens: 5,
        cache_creation_input_tokens: 3,
        cache_read_input_tokens: 2,
        output_tokens_details: { thinking_tokens: 4 },
      },
    }),
  ]);
  const fullOutcome = await full.runner.run(baseTask());
  assert.deepEqual(fullOutcome.usage, {
    inputTokens: 15,
    outputTokens: 5,
    totalTokens: 20,
    cacheReadTokens: 2,
    cacheWriteTokens: 3,
    reasoningTokens: 4,
  });

  const emptyCaches = make([
    messageReply('x', {
      usage: {
        input_tokens: 10,
        output_tokens: 5,
        cache_creation_input_tokens: null,
        cache_read_input_tokens: null,
        output_tokens_details: null,
      },
    }),
  ]);
  const emptyOutcome = await emptyCaches.runner.run(baseTask());
  assert.deepEqual(emptyOutcome.usage, { inputTokens: 10, outputTokens: 5, totalTokens: 15 });

  const missing = make([
    {
      status: 200,
      body: {
        type: 'message',
        role: 'assistant',
        content: [{ type: 'text', text: 'x' }],
        stop_reason: 'end_turn',
      },
    },
  ]);
  const missingOutcome = await missing.runner.run(baseTask());
  assert.equal('usage' in missingOutcome, false);
});

test('an explicit timeout lets a long deadline return text', async () => {
  const { runner } = make([messageReply('ok')]);
  const outcome = await runner.run(
    baseTask({ deadlineAt: new Date(Date.now() + 3 * 60 * 60 * 1000) }),
  );
  assert.equal(outcome.text, 'ok');
});

test('a past deadline fails within 2 seconds', { timeout: 2_000 }, async () => {
  const { runner } = make([{ status: 200, body: {}, hang: true }]);
  await assert.rejects(
    () => runner.run(baseTask({ deadlineAt: new Date(Date.now() - 1000) })),
    (error: unknown) => {
      assert.ok(error instanceof LlmError);
      assert.ok(error.code === 'timeout' || error.code === 'aborted');
      return true;
    },
  );
});

test('server errors are not retried inside the SDK', async () => {
  const server = make([anthropicErrorReply(500, 'oops')]);
  await rejectCode(() => server.runner.run(baseTask()), 'network');
  assert.equal(server.fake.requests.length, 1);

  const overloaded = make([anthropicErrorReply(529, 'overloaded', 'overloaded_error')]);
  await rejectCode(() => overloaded.runner.run(baseTask()), 'network');
  assert.equal(overloaded.fake.requests.length, 1);
});

test('tool use without tools is output and the body has no tools key', async () => {
  const { fake, runner } = make([
    messageReply([{ type: 'tool_use', id: 'toolu_1', name: 'x', input: {} }], {
      stopReason: 'tool_use',
    }),
  ]);
  await rejectCode(
    () => runner.run(baseTask()),
    'output',
    'LLM returned tool calls but no tools are configured',
  );
  assert.equal(fake.requests.length, 1);
  assert.equal('tools' in bodyAt(fake, 0), false);
});

test('a request without params keeps ANTHROPIC_MAX_TOKENS', async () => {
  const { fake, runner } = make([messageReply('hello')]);
  await runner.run(baseTask());
  assert.equal(bodyAt(fake, 0)['max_tokens'], ANTHROPIC_MAX_TOKENS);
});

test('pack params override max_tokens and add temperature', async () => {
  const { fake, runner } = make([messageReply('hello')]);
  await runner.run(baseTask({ params: { max_tokens: 1000, temperature: 0.2 } }));
  const body = bodyAt(fake, 0);
  assert.equal(body['max_tokens'], 1000);
  assert.equal(body['temperature'], 0.2);
});

test('validateParams rejects system and accepts max_tokens', () => {
  const { runner } = make([]);
  assert.equal(runner.validateParams?.({ system: 'x' }), '"system" is set by the worker');
  assert.equal(runner.validateParams?.({ max_tokens: 1 }), undefined);
});

test('runner identity reports the Anthropic SDK and chat capabilities', async () => {
  const { runner } = make([messageReply('ok')]);
  assert.equal(runner.name, 'anthropic');
  assert.equal(runner.version, '1.21.0');
  assert.deepEqual(runner.capabilities, { workspace: false, jsonSchema: true, tools: true });
});

function restoreEnv(name: string, value: string | undefined): void {
  if (isPresent(value)) {
    process.env[name] = value;
    return;
  }
  delete process.env[name];
}
