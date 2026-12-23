/** Worker model-runner factory. Each case passes its own config and env. */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import type { WorkerConfig } from '../../config/worker.ts';
import { createLlmRunner } from './create-llm-runner.ts';

function baseConfig(overrides: Partial<WorkerConfig> = {}): WorkerConfig {
  return {
    rabbitUrl: 'amqp://x',
    prefix: 'mira',
    route: 'default',
    workerId: 'w',
    concurrency: 1,
    workspaceRoot: path.join(tmpdir(), 'mira-worker'),
    checkout: 'fresh',
    gitUsername: 'oauth2',
    gitTokenEnv: 'WORKER_GIT_TOKEN',
    engine: 'openai',
    llmBaseUrl: 'https://llm.test/v1',
    llmKeyEnv: 'WORKER_LLM_API_KEY',
    allowedModels: [],
    harnessDir: path.resolve('harness'),
    ...overrides,
  };
}

test('createLlmRunner returns the openai runner', () => {
  const runner = createLlmRunner(baseConfig(), { WORKER_LLM_API_KEY: 'k' });
  assert.equal(runner.name, 'openai');
});

test('createLlmRunner returns the anthropic runner without a base URL', () => {
  const { llmBaseUrl: _llmBaseUrl, ...withoutBaseUrl } = baseConfig({ engine: 'anthropic' });
  const runner = createLlmRunner(withoutBaseUrl, { WORKER_LLM_API_KEY: 'k' });
  assert.equal(runner.name, 'anthropic');
  assert.deepEqual(runner.capabilities, { workspace: false, jsonSchema: true, tools: true });
});

test('createLlmRunner returns the anthropic runner when a base URL is set', () => {
  const runner = createLlmRunner(
    baseConfig({ engine: 'anthropic', llmBaseUrl: 'https://llm-proxy.test' }),
    { WORKER_LLM_API_KEY: 'k' },
  );
  assert.equal(runner.name, 'anthropic');
});

test('createLlmRunner does not read a missing anthropic key file at creation', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mira-anthropic-key-'));
  const missing = path.join(dir, 'missing-key');
  const { llmBaseUrl: _llmBaseUrl, ...withoutBaseUrl } = baseConfig({ engine: 'anthropic' });
  assert.equal(existsSync(missing), false);
  assert.doesNotThrow(() => createLlmRunner(withoutBaseUrl, { WORKER_LLM_API_KEY_FILE: missing }));
});

test('createLlmRunner returns the opencode runner', () => {
  const runner = createLlmRunner(
    baseConfig({ engine: 'opencode', opencodeProvider: 'anthropic' }),
    { WORKER_LLM_API_KEY: 'k' },
  );
  assert.equal(runner.name, 'opencode');
  assert.equal(runner.version, '2.5.1');
  assert.equal(runner.capabilities.workspace, true);
});

test('createLlmRunner does not start an opencode host at creation', () => {
  const missing = path.join(tmpdir(), `mira-missing-opencode-key-${process.pid}`);
  const before = readdirSync(tmpdir()).filter((name) => name.startsWith('mira-opencode-'));
  assert.doesNotThrow(() =>
    createLlmRunner(baseConfig({ engine: 'opencode', opencodeProvider: 'anthropic' }), {
      WORKER_LLM_API_KEY_FILE: missing,
    }),
  );
  const after = readdirSync(tmpdir()).filter((name) => name.startsWith('mira-opencode-'));
  assert.deepEqual(after, before);
});

test('createLlmRunner returns the cli runner', () => {
  const runner = createLlmRunner({ ...baseConfig(), engine: 'cli' }, { WORKER_LLM_API_KEY: 'k' });
  assert.equal(runner.name, 'cli');
});

test('createLlmRunner returns the cli runner without a model API key', () => {
  const runner = createLlmRunner({ ...baseConfig(), engine: 'cli' }, {});
  assert.equal(runner.name, 'cli');
});

test('createLlmRunner requires WORKER_OPENCODE_PROVIDER for engine opencode', () => {
  assert.throws(
    () => createLlmRunner(baseConfig({ engine: 'opencode' }), { WORKER_LLM_API_KEY: 'k' }),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, 'WORKER_OPENCODE_PROVIDER is required for engine opencode');
      return true;
    },
  );
});

test('createLlmRunner returns the cursor runner', () => {
  const workspaceRoot = mkdtempSync(path.join(tmpdir(), 'mira-cursor-'));
  const runner = createLlmRunner(baseConfig({ engine: 'cursor', workspaceRoot }), {
    WORKER_LLM_API_KEY: 'k',
  });
  assert.equal(runner.name, 'cursor');
  assert.deepEqual(runner.capabilities, { workspace: true, jsonSchema: true, tools: false });
});

test('createLlmRunner does not create cursor state before the first run', () => {
  const workspaceRoot = mkdtempSync(path.join(tmpdir(), 'mira-cursor-lazy-'));
  const missing = path.join(workspaceRoot, 'missing-key');
  assert.doesNotThrow(() =>
    createLlmRunner(baseConfig({ engine: 'cursor', workspaceRoot }), {
      WORKER_LLM_API_KEY_FILE: missing,
    }),
  );
  assert.equal(existsSync(path.join(workspaceRoot, 'cursor-state')), false);
});

test('createLlmRunner does not read a missing key file at creation', () => {
  const missing = path.join(tmpdir(), `mira-missing-llm-key-${process.pid}`);
  assert.doesNotThrow(() => createLlmRunner(baseConfig(), { WORKER_LLM_API_KEY_FILE: missing }));
});
