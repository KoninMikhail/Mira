/**
 * Cursor runner contract suite and agent-option checks. The SDK is a fake:
 * nothing in this file opens a socket.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';

import {
  AuthenticationError,
  ConfigurationError,
  JsonlLocalAgentStore,
  NetworkError,
  RateLimitError,
} from '@cursor/sdk';

import { isPresent } from '../../../shared/lib/guards/index.ts';
import { LlmError, type LlmRunner, type LlmTask } from '../../../worker/ports/llm.ts';
import { runLlmContractSuite, type ContractScenario } from '../contract/index.ts';
import type { SecretSource } from '../secret-source.ts';
import { createCursorRunner } from './create-cursor-runner.ts';
import { CursorFake } from './cursor-fake.ts';
import type { FakeStep } from './fake-step.ts';

const SECRET = 'sk-cursor-1';

async function waitUntil(ready: () => boolean, label: string): Promise<void> {
  const deadline = Date.now() + 2_000;
  while (!ready()) {
    if (Date.now() >= deadline)
      throw new Error(`timed out waiting for ${label}`);
    await setTimeout(5);
  }
}

function requirePresent<T>(value: T | undefined, label: string): T {
  if (!isPresent(value))
    throw new Error(`missing ${label}`);
  return value;
}

function baseTask(overrides: Partial<LlmTask> = {}): LlmTask {
  return {
    model: 'cursor-model',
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

function ok(text: string): FakeStep {
  return { kind: 'result', result: { status: 'finished', result: text } };
}

function stepsFor(scenario: ContractScenario): FakeStep[] {
  switch (scenario) {
    case 'text-ok': {
      return [{ kind: 'result', result: { status: 'finished', result: 'hello' } }];
    }
    case 'json-ok': {
      return [{ kind: 'result', result: { status: 'finished', result: '{"ok":true}' } }];
    }
    case 'usage': {
      return [
        {
          kind: 'result',
          result: {
            status: 'finished',
            result: 'x',
            usage: {
              inputTokens: 11,
              outputTokens: 7,
              cacheReadTokens: 0,
              cacheWriteTokens: 0,
              totalTokens: 18,
            },
          },
        },
      ];
    }
    case 'auth-401': {
      return [{ kind: 'send-throws', error: new AuthenticationError('bad key', { status: 401 }) }];
    }
    case 'rate-limit-429': {
      return [{ kind: 'send-throws', error: new RateLimitError('slow down', { status: 429 }) }];
    }
    case 'server-500': {
      return [{ kind: 'send-throws', error: new NetworkError('oops', { status: 500 }) }];
    }
    case 'deadline': {
      return [{ kind: 'hang' }];
    }
    case 'pre-aborted': {
      return [];
    }
    case 'secret-in-error': {
      return [
        { kind: 'send-throws', error: new NetworkError(`leaked ${SECRET}`, { status: 500 }) },
      ];
    }
    default: {
      return unknownScenario(scenario);
    }
  }
}

function unknownScenario(scenario: never): never {
  throw new Error(`unknown contract scenario: ${String(scenario)}`);
}

interface Harness {
  readonly runner: LlmRunner;
  readonly fake: CursorFake;
  readonly stateRoot: string;
}

async function withRunner(
  steps: readonly FakeStep[],
  body: (env: Harness) => Promise<void>,
  extras?: { apiKey?: SecretSource; disposeStores?: () => Promise<void> },
): Promise<void> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'mira-cursor-test-'));
  const stateRoot = path.join(root, 'cursor-state');
  const fake = new CursorFake(steps);
  const runner = createCursorRunner({
    apiKey: extras?.apiKey ?? { read: () => SECRET },
    stateRoot,
    createAgent: fake.createAgent,
    disposeStores: extras?.disposeStores ?? (async () => {}),
  });
  try {
    await body({ runner, fake, stateRoot });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function rejected(pending: Promise<unknown>): Promise<LlmError> {
  try {
    await pending;
  } catch (error: unknown) {
    assert.ok(error instanceof LlmError);
    return error;
  }
  throw new Error('expected LlmError');
}

let scratch: string | undefined;

runLlmContractSuite('cursor', {
  async setup(scenario) {
    scratch = await mkdtemp(path.join(os.tmpdir(), 'mira-cursor-test-'));
    const stateRoot = path.join(scratch, 'cursor-state');
    const fake = new CursorFake(stepsFor(scenario));
    const runner = createCursorRunner({
      apiKey: { read: () => SECRET },
      stateRoot,
      createAgent: fake.createAgent,
      disposeStores: async () => {},
    });
    return { runner, secret: SECRET, requestCount: () => fake.creates.length };
  },
  async teardown() {
    const root = scratch;
    scratch = undefined;
    if (isPresent(root))
      await rm(root, { recursive: true, force: true });
  },
});

test('runner identity and capabilities', async () => {
  await withRunner([], async ({ runner }) => {
    assert.equal(runner.name, 'cursor');
    assert.equal(runner.version, '1.6.0');
    assert.deepEqual(runner.capabilities, { workspace: true, jsonSchema: true, tools: false });
  });
});

test('agent options without a workspace are read-only and isolated', async () => {
  await withRunner([ok('hello')], async ({ runner, fake, stateRoot }) => {
    await runner.run(baseTask());
    const created = requirePresent(fake.creates[0], 'agent options');
    assert.equal(created.apiKey, SECRET);
    assert.deepEqual(created.model, { id: 'cursor-model' });
    assert.deepEqual(created.tools, []);
    const local = requirePresent(created.local, 'local');
    assert.equal(local.enableAgentRetries, false);
    assert.deepEqual(local.settingSources, []);
    const cwd = requirePresent(local.cwd, 'cwd');
    assert.equal(path.dirname(cwd), stateRoot);
    assert.equal(path.basename(cwd).startsWith('run-'), true);
    assert.ok(local.store instanceof JsonlLocalAgentStore);
    assert.equal(isPresent(local.fs), true);
    for (const key of ['mcpServers', 'systemPrompt', 'cloud', 'agents', 'disallowedTools'])
      assert.equal(key in created, false);
    for (const key of ['sandboxOptions', 'customTools', 'onToolApproval'])
      assert.equal(key in local, false);
    assert.deepEqual(readdirSync(stateRoot), []);
  });
});

test('a workspace mounts the checkout and the read tools', async () => {
  const workspaceDir = await mkdtemp(path.join(os.tmpdir(), 'mira-cursor-work-'));
  try {
    writeFileSync(path.join(workspaceDir, 'README.md'), 'hi');
    await withRunner([ok('hi')], async ({ runner, fake }) => {
      await runner.run(baseTask({ workspaceDir }));
      const created = requirePresent(fake.creates[0], 'agent options');
      assert.deepEqual(created.tools, ['read', 'grep', 'glob', 'ls']);
      const local = requirePresent(created.local, 'local');
      const mounted = requirePresent(local.fs, 'fs');
      if (typeof mounted === 'function')
        throw new Error('expected a FileSystem');
      assert.deepEqual(await mounted.stat('/README.md'), { kind: 'file' });
    });
  } finally {
    await rm(workspaceDir, { recursive: true, force: true });
  }
});

test('the prompt joins messages and a text task sends no schema', async () => {
  await withRunner([ok('hello')], async ({ runner, fake }) => {
    await runner.run(baseTask());
    const sent = requirePresent(fake.sends[0], 'send');
    assert.equal(sent.message, 'sys\n\nhi');
    assert.deepEqual(sent.options, {});
  });
});

test('assistant messages are rejected before an agent is created', async () => {
  await withRunner([ok('nope')], async ({ runner, fake }) => {
    const error = await rejected(
      runner.run(
        baseTask({
          messages: [
            { role: 'user', content: 'a' },
            { role: 'assistant', content: 'b' },
          ],
        }),
      ),
    );
    assert.equal(error.code, 'internal');
    assert.equal(error.message, 'cursor adapter does not support assistant messages');
    assert.equal(fake.creates.length, 0);
  });
});

test('each run reads the api key again', async () => {
  const keys = ['k1', 'k2'];
  await withRunner(
    [ok('a'), ok('b')],
    async ({ runner, fake }) => {
      await runner.run(baseTask());
      await runner.run(baseTask());
      assert.equal(requirePresent(fake.creates[0], 'first').apiKey, 'k1');
      assert.equal(requirePresent(fake.creates[1], 'second').apiKey, 'k2');
    },
    {
      apiKey: {
        read: () => {
          const next = keys.shift();
          if (!isPresent(next))
            throw new Error('no key');
          return next;
        },
      },
    },
  );
});

test('a key read failure is auth and creates no agent', async () => {
  await withRunner(
    [ok('nope')],
    async ({ runner, fake }) => {
      const error = await rejected(runner.run(baseTask()));
      assert.equal(error.code, 'auth');
      assert.equal(error.message, 'LLM api key is unavailable: WORKER_LLM_API_KEY_FILE is empty');
      assert.equal(fake.creates.length, 0);
    },
    {
      apiKey: {
        read: () => {
          throw new Error('WORKER_LLM_API_KEY_FILE is empty');
        },
      },
    },
  );
});

test('outputSchema is sent only for an object schema', async () => {
  const objectSchema = { type: 'object', properties: { ok: { type: 'boolean' } } };
  await withRunner([ok('a'), ok('b'), ok('c')], async ({ runner, fake }) => {
    await runner.run(baseTask({ output: { type: 'json', schemaName: 'r', schema: objectSchema } }));
    await runner.run(baseTask({ output: { type: 'json', schemaName: 'r' } }));
    await runner.run(
      baseTask({ output: { type: 'json', schemaName: 'r', schema: { type: 'array' } } }),
    );
    assert.deepEqual(
      requirePresent(fake.sends[0], 'object schema').options.outputSchema,
      objectSchema,
    );
    assert.equal('outputSchema' in requirePresent(fake.sends[1], 'name only').options, false);
    assert.equal('outputSchema' in requirePresent(fake.sends[2], 'array schema').options, false);
  });
});

test('structured output wins over the reply text', async () => {
  await withRunner(
    [
      {
        kind: 'result',
        result: {
          status: 'finished',
          result: 'Here: {"ok":true}',
          structuredOutput: { ok: true },
        },
      },
    ],
    async ({ runner }) => {
      const outcome = await runner.run(baseTask());
      assert.equal(outcome.text, '{"ok":true}');
    },
  );
});

test('a finished run without text yields an empty string', async () => {
  await withRunner([{ kind: 'result', result: { status: 'finished' } }], async ({ runner }) => {
    const outcome = await runner.run(baseTask());
    assert.equal(outcome.text, '');
  });
});

test('run errors map to output, truncated, and redacted internal', async () => {
  await withRunner(
    [
      {
        kind: 'result',
        result: {
          status: 'error',
          error: { message: 'm', code: 'structured_output_schema_mismatch' },
        },
      },
      {
        kind: 'result',
        result: { status: 'error', error: { message: 'cap', code: 'run_limit_reached' } },
      },
      {
        kind: 'result',
        result: { status: 'error', error: { message: 'x sk-cursor-1', code: 'boom' } },
      },
    ],
    async ({ runner }) => {
      const output = await rejected(runner.run(baseTask()));
      assert.equal(output.code, 'output');
      const truncated = await rejected(runner.run(baseTask()));
      assert.equal(truncated.code, 'truncated');
      const internal = await rejected(runner.run(baseTask()));
      assert.equal(internal.code, 'internal');
      assert.equal(internal.message.includes(SECRET), false);
    },
  );
});

test('an external cancel is aborted', async () => {
  await withRunner([{ kind: 'result', result: { status: 'cancelled' } }], async ({ runner }) => {
    const error = await rejected(runner.run(baseTask()));
    assert.equal(error.code, 'aborted');
    assert.equal(error.message, 'LLM run was cancelled');
  });
});

test('abort during a run cancels and closes the agent', async () => {
  const controller = new AbortController();
  await withRunner([{ kind: 'hang' }], async ({ runner, fake }) => {
    const pending = runner.run(baseTask({ signal: controller.signal }));
    await waitUntil(() => fake.sends.length === 1, 'the hanging send');
    controller.abort();
    const error = await rejected(pending);
    assert.equal(error.code, 'aborted');
    assert.equal(fake.cancels, 1);
    assert.equal(fake.closes, 1);
  });
});

test('the deadline timer cancels a hung run', async () => {
  const controller = new AbortController();
  await withRunner([{ kind: 'hang' }], async ({ runner, fake }) => {
    const error = await rejected(
      runner.run(baseTask({ signal: controller.signal, deadlineAt: new Date(Date.now() + 50) })),
    );
    assert.equal(error.code, 'timeout');
    assert.equal(error.message, 'LLM request timed out');
    assert.equal(controller.signal.aborted, false);
    assert.equal(fake.cancels, 1);
  });
});

test('abort while the agent is being created closes it without sending', async () => {
  const controller = new AbortController();
  await withRunner(
    [{ kind: 'slow-create', delayMs: 100, result: { status: 'finished', result: 'late' } }],
    async ({ runner, fake }) => {
      const pending = runner.run(baseTask({ signal: controller.signal }));
      await setTimeout(10);
      controller.abort();
      const error = await rejected(pending);
      assert.equal(error.code, 'aborted');
      await setTimeout(150);
      assert.equal(fake.closes, 1);
      assert.equal(fake.sends.length, 0);
    },
  );
});

test('a pre-aborted signal does not touch the state root', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'mira-cursor-test-'));
  try {
    const stateRoot = path.join(root, 'cursor-state');
    const fake = new CursorFake([]);
    const runner = createCursorRunner({
      apiKey: { read: () => SECRET },
      stateRoot,
      createAgent: fake.createAgent,
      disposeStores: async () => {},
    });
    const controller = new AbortController();
    controller.abort();
    const error = await rejected(runner.run(baseTask({ signal: controller.signal })));
    assert.equal(error.code, 'aborted');
    assert.equal(fake.creates.length, 0);
    assert.equal(existsSync(stateRoot), false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a wait failure is mapped and the state directory is removed', async () => {
  await withRunner(
    [{ kind: 'wait-throws', error: new NetworkError('down', { status: 503 }) }],
    async ({ runner, fake, stateRoot }) => {
      const error = await rejected(runner.run(baseTask()));
      assert.equal(error.code, 'network');
      assert.equal(error.status, 503);
      assert.equal(fake.closes, 1);
      assert.deepEqual(readdirSync(stateRoot), []);
    },
  );
});

test('a create failure is mapped and does not send', async () => {
  await withRunner(
    [{ kind: 'create-throws', error: new ConfigurationError('Unknown model x') }],
    async ({ runner, fake }) => {
      const error = await rejected(runner.run(baseTask()));
      assert.equal(error.code, 'model');
      assert.equal(fake.sends.length, 0);
    },
  );
});

test('stale state is wiped once before the first run', async () => {
  await withRunner([ok('ok')], async ({ runner, stateRoot }) => {
    await mkdir(path.join(stateRoot, 'run-stale'), { recursive: true });
    writeFileSync(path.join(stateRoot, 'run-stale', 'x.txt'), 'stale');
    await runner.run(baseTask());
    assert.deepEqual(readdirSync(stateRoot), []);
  });
});

test('parallel runs both finish and leave the state root empty', async () => {
  await withRunner([ok('a'), ok('b')], async ({ runner, stateRoot }) => {
    const [first, second] = await Promise.all([runner.run(baseTask()), runner.run(baseTask())]);
    assert.deepEqual([first.text, second.text].sort(), ['a', 'b']);
    assert.deepEqual(readdirSync(stateRoot), []);
  });
});

test('usage copies positive cache fields and omits a missing report', async () => {
  await withRunner(
    [
      {
        kind: 'result',
        result: {
          status: 'finished',
          result: 'x',
          usage: {
            inputTokens: 11,
            outputTokens: 7,
            cacheReadTokens: 3,
            cacheWriteTokens: 0,
            totalTokens: 18,
            reasoningTokens: 2,
          },
        },
      },
      { kind: 'result', result: { status: 'finished', result: 'y' } },
    ],
    async ({ runner }) => {
      const withUsage = await runner.run(baseTask());
      assert.deepEqual(withUsage.usage, {
        inputTokens: 11,
        outputTokens: 7,
        totalTokens: 18,
        cacheReadTokens: 3,
        reasoningTokens: 2,
      });
      const withoutUsage = await runner.run(baseTask());
      assert.equal('usage' in withoutUsage, false);
    },
  );
});

test('close disposes local stores once', async () => {
  let calls = 0;
  await withRunner(
    [],
    async ({ runner }) => {
      await runner.close?.();
      assert.equal(calls, 1);
    },
    {
      disposeStores: async () => {
        calls += 1;
      },
    },
  );
});
