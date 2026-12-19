/** Git workspace factory. */
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { GitWorkspaceProvider } from '../../adapters/workspace/git/index.ts';
import type { WorkerConfig } from '../../config/worker.ts';
import { createWorkspaceProvider } from './create-workspace-provider.ts';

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

test('createWorkspaceProvider returns a git workspace for a fresh checkout', () => {
  const workspaces = createWorkspaceProvider(baseConfig({ checkout: 'fresh' }), {
    WORKER_GIT_TOKEN: 'g',
  });
  assert.ok(workspaces instanceof GitWorkspaceProvider);
});
