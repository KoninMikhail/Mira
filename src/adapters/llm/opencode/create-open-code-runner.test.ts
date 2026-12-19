/** OpenCode runner contract suite. The host is a fake: nothing here opens a socket. */
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { isPresent } from '../../../shared/lib/guards/index.ts';
import { LlmError, type LlmRunner, type LlmTask } from '../../../worker/ports/llm.ts';
import type { WorkerToolCatalog } from '../../../worker/ports/tools.ts';
import { runLlmContractSuite, type ContractScenario } from '../contract/index.ts';
import type { SecretSource } from '../secret-source.ts';
import { createOpenCodeRunner } from './create-open-code-runner.ts';
import type { FakeGenerateReply } from './fake-generate-reply.ts';
import { FakeOpenCodeHost } from './fake-open-code-host.ts';
import { OPENCODE_JSON_INSTRUCTION } from './open-code-json-instruction.ts';
import { OPENCODE_PERMISSIONS } from './open-code-permissions.ts';
import { serviceUnavailable } from './service-unavailable.ts';

const SECRET = 'sk-oc-secret-1';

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

function keySource(read: () => string): SecretSource {
  return { read };
}

function repliesFor(scenario: ContractScenario): FakeGenerateReply[] {
  switch (scenario) {
    case 'text-ok': {
      return [{ text: 'hello' }];
    }
    case 'json-ok': {
      return [{ text: '{"ok":true}' }];
    }
    case 'usage': {
      return [
        { text: 'x', tokens: { input: 11, output: 7, reasoning: 0, cache: { read: 0, write: 0 } } },
      ];
    }
    case 'auth-401': {
      return [{ error: serviceUnavailable('401 Unauthorized: invalid api key') }];
    }
    case 'rate-limit-429': {
      return [{ error: serviceUnavailable('429 Too Many Requests: rate limit exceeded') }];
    }
    case 'server-500': {
      return [{ error: serviceUnavailable('500 Internal Server Error') }];
    }
    case 'deadline': {
      return [{ hang: true }];
    }
    case 'pre-aborted': {
      return [];
    }
    case 'secret-in-error': {
      return [{ error: serviceUnavailable('500 upstream echoed sk-oc-secret-1') }];
    }
    default: {
      return unknownScenario(scenario);
    }
  }
}

function unknownScenario(scenario: never): never {
  throw new Error(`unknown contract scenario: ${String(scenario)}`);
}

function inside(parent: string, child: string): boolean {
  const fromParent = relative(parent, child);
  return fromParent !== '' && !fromParent.startsWith('..') && !isAbsolute(fromParent);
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

describe('opencode runner', { concurrency: false }, () => {
  let scratchRoot = '';
  let active: LlmRunner | undefined;

  before(async () => {
    scratchRoot = await mkdtemp(join(tmpdir(), 'oc-test-'));
  });

  after(async () => {
    if (scratchRoot === '')
      return;
    await rm(scratchRoot, { recursive: true, force: true });
  });

  runLlmContractSuite('opencode', {
    async setup(scenario) {
      const host = new FakeOpenCodeHost(repliesFor(scenario));
      const runner = createOpenCodeRunner({
        provider: 'anthropic',
        apiKey: keySource(() => SECRET),
        createHost: async () => host,
        scratchRoot,
      });
      active = runner;
      return { runner, secret: SECRET, requestCount: () => host.generateCalls.length };
    },
    async teardown() {
      await active?.close?.();
      active = undefined;
    },
  });

  test('runner identity and capabilities', () => {
    const runner = createOpenCodeRunner({
      provider: 'anthropic',
      apiKey: keySource(() => SECRET),
      scratchRoot,
    });
    assert.equal(runner.name, 'opencode');
    assert.equal(runner.version, '2.5.1');
    assert.deepEqual(runner.capabilities, { workspace: true, jsonSchema: false, tools: false });
  });

  test('the host is created on the first run', async () => {
    let calls = 0;
    const runner = createOpenCodeRunner({
      provider: 'anthropic',
      apiKey: keySource(() => SECRET),
      createHost: async () => {
        calls += 1;
        return new FakeOpenCodeHost([{ text: 'hello' }]);
      },
      scratchRoot,
    });
    assert.equal(calls, 0);
    assert.equal(
      readdirSync(scratchRoot).some((name) => name.startsWith('mira-opencode-')),
      false,
    );
    await runner.run(baseTask());
    assert.equal(calls, 1);
  });

  test('a session is created on the workspace with the deny ruleset', async () => {
    const workspaceDir = await mkdtemp(join(scratchRoot, 'ws-'));
    const host = new FakeOpenCodeHost([{ text: 'hello' }]);
    const runner = createOpenCodeRunner({
      provider: 'anthropic',
      apiKey: keySource(() => SECRET),
      createHost: async () => host,
      scratchRoot,
    });
    await runner.run(baseTask({ workspaceDir }));
    assert.deepEqual(host.createdSessions[0], {
      title: 'mira-worker',
      location: { directory: workspaceDir },
      model: { id: 'contract-model', providerID: 'anthropic' },
      permissions: OPENCODE_PERMISSIONS,
    });
  });

  test('shell is denied and no rule asks', async () => {
    const host = new FakeOpenCodeHost([{ text: 'hello' }]);
    const runner = createOpenCodeRunner({
      provider: 'anthropic',
      apiKey: keySource(() => SECRET),
      createHost: async () => host,
      scratchRoot,
    });
    await runner.run(baseTask());
    const permissions = host.createdSessions[0]?.permissions;
    assert.ok(permissions);
    assert.equal(
      permissions.some(
        (rule) => rule.action === 'shell' && rule.resource === '*' && rule.effect === 'deny',
      ),
      true,
    );
    const last = permissions.findLast((rule) => rule.action === 'shell' || rule.action === '*');
    assert.equal(last?.effect, 'deny');
    assert.equal(
      permissions.some((rule) => rule.effect === 'ask'),
      false,
    );
  });

  test('a missing workspace uses the private empty directory', async () => {
    const host = new FakeOpenCodeHost([{ text: 'hello' }]);
    const runner = createOpenCodeRunner({
      provider: 'anthropic',
      apiKey: keySource(() => SECRET),
      createHost: async () => host,
      scratchRoot,
    });
    await runner.run(baseTask());
    const directory = host.createdSessions[0]?.location.directory;
    assert.ok(directory);
    assert.equal(directory.endsWith('empty'), true);
    assert.equal(inside(scratchRoot, directory), true);
    assert.equal(existsSync(directory), true);
    assert.deepEqual(readdirSync(directory), []);
  });

  test('generate receives the flattened prompt and the task signal', async () => {
    const host = new FakeOpenCodeHost([{ text: 'hello' }, { text: '{"ok":true}' }]);
    const runner = createOpenCodeRunner({
      provider: 'anthropic',
      apiKey: keySource(() => SECRET),
      createHost: async () => host,
      scratchRoot,
    });
    const textTask = baseTask();
    await runner.run(textTask);
    assert.equal(host.generateCalls[0]?.prompt, 'sys\n\nhi');
    assert.equal(host.generateCalls[0]?.signal, textTask.signal);
    await runner.run(baseTask({ output: { type: 'json', schemaName: 'review' } }));
    assert.equal(host.generateCalls[1]?.prompt.endsWith(OPENCODE_JSON_INSTRUCTION), true);
  });

  test('concurrent runs share one host', async () => {
    let calls = 0;
    let configDir = '';
    const host = new FakeOpenCodeHost([{ text: 'a' }, { text: 'b' }, { text: 'c' }]);
    const runner = createOpenCodeRunner({
      provider: 'anthropic',
      apiKey: keySource(() => SECRET),
      createHost: async (options) => {
        calls += 1;
        configDir = options.configDir;
        return host;
      },
      scratchRoot,
    });
    await Promise.all([runner.run(baseTask()), runner.run(baseTask()), runner.run(baseTask())]);
    assert.equal(calls, 1);
    assert.equal(configDir.endsWith('config'), true);
    assert.equal(existsSync(configDir), true);
    assert.equal(inside(scratchRoot, configDir), true);
  });

  test('a failed host start is retried and the secret stays out of the error', async () => {
    let calls = 0;
    const host = new FakeOpenCodeHost([{ text: 'ok' }]);
    const runner = createOpenCodeRunner({
      provider: 'anthropic',
      apiKey: keySource(() => SECRET),
      createHost: async () => {
        calls += 1;
        if (calls === 1)
          throw new Error('boom sk-oc-secret-1');
        return host;
      },
      scratchRoot,
    });
    const error = await rejected(runner.run(baseTask()));
    assert.equal(error.code, 'internal');
    assert.equal(error.message.startsWith('opencode host failed to start'), true);
    assert.equal(error.message.includes(SECRET), false);
    const outcome = await runner.run(baseTask());
    assert.equal(outcome.text, 'ok');
    assert.equal(calls, 2);
  });

  test('the same key is stored once', async () => {
    const host = new FakeOpenCodeHost([{ text: 'a' }, { text: 'b' }]);
    const runner = createOpenCodeRunner({
      provider: 'anthropic',
      apiKey: keySource(() => SECRET),
      createHost: async () => host,
      scratchRoot,
    });
    await runner.run(baseTask());
    await runner.run(baseTask());
    assert.equal(host.credentials.length, 1);
    assert.deepEqual(host.credentials[0], {
      id: 'cred-1',
      integrationID: 'anthropic',
      key: SECRET,
      activate: true,
      label: 'mira-worker',
    });
  });

  test('a changed key replaces the stored credential', async () => {
    const keys = ['k1', 'k2'];
    let index = 0;
    const host = new FakeOpenCodeHost([{ text: 'a' }, { text: 'b' }]);
    const runner = createOpenCodeRunner({
      provider: 'anthropic',
      apiKey: keySource(() => {
        const key = keys[index];
        index += 1;
        if (!isPresent(key))
          throw new Error('no key left');
        return key;
      }),
      createHost: async () => host,
      scratchRoot,
    });
    await runner.run(baseTask());
    await runner.run(baseTask());
    assert.deepEqual(
      host.credentials.map((entry) => entry.key),
      ['k1', 'k2'],
    );
    assert.deepEqual(host.removedCredentials, ['cred-1']);
  });

  test('an unreadable key fails before generate', async () => {
    const host = new FakeOpenCodeHost([{ text: 'hello' }]);
    const runner = createOpenCodeRunner({
      provider: 'anthropic',
      apiKey: keySource(() => {
        throw new Error('WORKER_LLM_API_KEY is empty');
      }),
      createHost: async () => host,
      scratchRoot,
    });
    const error = await rejected(runner.run(baseTask()));
    assert.equal(error.code, 'auth');
    assert.equal(error.message.startsWith('LLM api key is unavailable'), true);
    assert.equal(host.generateCalls.length, 0);
  });

  test('run does not write the provider key into process.env', async () => {
    const host = new FakeOpenCodeHost([{ text: 'hello' }]);
    const runner = createOpenCodeRunner({
      provider: 'anthropic',
      apiKey: keySource(() => SECRET),
      createHost: async () => host,
      scratchRoot,
    });
    const before = { ...process.env };
    await runner.run(baseTask());
    assert.deepEqual({ ...process.env }, before);
    assert.equal(
      Object.values(process.env).some((value) => value?.includes(SECRET)),
      false,
    );
  });

  test('an aborted generate interrupts and removes the session', { timeout: 5_000 }, async () => {
    const host = new FakeOpenCodeHost([{ hang: true }]);
    const runner = createOpenCodeRunner({
      provider: 'anthropic',
      apiKey: keySource(() => SECRET),
      createHost: async () => host,
      scratchRoot,
    });
    const controller = new AbortController();
    const pending = runner.run(baseTask({ signal: controller.signal }));
    const timer = setTimeout(() => {
      controller.abort();
    }, 50);
    const started = Date.now();
    const error = await rejected(pending);
    clearTimeout(timer);
    assert.equal(error.code, 'aborted');
    assert.equal(Date.now() - started < 1_000, true);
    assert.deepEqual(host.interrupted, ['ses-1']);
    assert.deepEqual(host.removedSessions, ['ses-1']);
  });

  test('an abort during host start rejects without waiting', { timeout: 5_000 }, async () => {
    const runner = createOpenCodeRunner({
      provider: 'anthropic',
      apiKey: keySource(() => SECRET),
      createHost: () =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolve(new FakeOpenCodeHost([]));
          }, 500);
        }),
      scratchRoot,
    });
    const controller = new AbortController();
    const pending = runner.run(baseTask({ signal: controller.signal }));
    setTimeout(() => {
      controller.abort();
    }, 20);
    const started = Date.now();
    const error = await rejected(pending);
    assert.equal(error.code, 'aborted');
    assert.equal(Date.now() - started < 300, true);
  });

  test('the session is removed after success and after an error', async () => {
    const host = new FakeOpenCodeHost([
      { text: 'hello' },
      { error: serviceUnavailable('401 Unauthorized: invalid api key') },
    ]);
    const runner = createOpenCodeRunner({
      provider: 'anthropic',
      apiKey: keySource(() => SECRET),
      createHost: async () => host,
      scratchRoot,
    });
    await runner.run(baseTask());
    await assert.rejects(() => runner.run(baseTask()));
    assert.equal(host.removedSessions.includes('ses-1'), true);
    assert.equal(host.removedSessions.includes('ses-2'), true);
  });

  test('a text run reports zero usage when the host omits tokens', async () => {
    const host = new FakeOpenCodeHost([{ text: 'hello' }]);
    const runner = createOpenCodeRunner({
      provider: 'anthropic',
      apiKey: keySource(() => SECRET),
      createHost: async () => host,
      scratchRoot,
    });
    const outcome = await runner.run(baseTask());
    assert.deepEqual(outcome.usage, { inputTokens: 0, outputTokens: 0, totalTokens: 0 });
  });

  test('close disposes the host once and rejects later runs', async () => {
    const host = new FakeOpenCodeHost([{ text: 'hello' }, { text: 'later' }]);
    const runner = createOpenCodeRunner({
      provider: 'anthropic',
      apiKey: keySource(() => SECRET),
      createHost: async () => host,
      scratchRoot,
    });
    const before = new Set(readdirSync(scratchRoot));
    await runner.run(baseTask());
    const created = readdirSync(scratchRoot).filter(
      (name) => name.startsWith('mira-opencode-') && !before.has(name),
    );
    assert.equal(created.length, 1);
    await runner.close?.();
    assert.equal(host.closeCount, 1);
    const dirName = created[0];
    assert.ok(dirName);
    assert.equal(existsSync(join(scratchRoot, dirName)), false);
    await runner.close?.();
    assert.equal(host.closeCount, 1);
    const error = await rejected(runner.run(baseTask()));
    assert.equal(error.code, 'internal');
    assert.equal(error.message, 'opencode runner is closed');
  });

  test('close before the first run does not create a host', async () => {
    let calls = 0;
    const runner = createOpenCodeRunner({
      provider: 'anthropic',
      apiKey: keySource(() => SECRET),
      createHost: async () => {
        calls += 1;
        return new FakeOpenCodeHost([]);
      },
      scratchRoot,
    });
    await runner.close?.();
    assert.equal(calls, 0);
  });

  test('a tool catalog is ignored', async () => {
    let calls = 0;
    const tools: WorkerToolCatalog = {
      list: () => [{ name: 'echo', description: 'Echo', inputSchema: { type: 'object' } }],
      call: () => {
        calls += 1;
        return Promise.resolve('nope');
      },
    };
    const host = new FakeOpenCodeHost([{ text: 'hello' }]);
    const runner = createOpenCodeRunner({
      provider: 'anthropic',
      apiKey: keySource(() => SECRET),
      createHost: async () => host,
      scratchRoot,
    });
    const outcome = await runner.run(baseTask({ tools }));
    assert.equal(outcome.text, 'hello');
    assert.equal(calls, 0);
  });
});
