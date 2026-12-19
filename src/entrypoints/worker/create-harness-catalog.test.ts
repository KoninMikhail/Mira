/** Harness catalog factory. */
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import type { WorkerConfig } from '../../config/worker.ts';
import { createHarnessCatalog } from './create-harness-catalog.ts';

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

test('createHarnessCatalog loads the built-in default pack', async () => {
  const catalog = await createHarnessCatalog(baseConfig({ harnessDir: path.resolve('harness') }));
  assert.equal(catalog.defaultPack, 'default');
});
