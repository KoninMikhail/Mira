/** Worker process config. Each case passes its own env object. */
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { FORBIDDEN_WORKER_ENV, WorkerConfigError, loadWorkerConfig } from './worker.ts';

const BASE_ENV: NodeJS.ProcessEnv = {
  RABBIT_URL: 'amqp://x',
  WORKER_ROUTE: 'default',
  WORKER_ENGINE: 'openai',
  WORKER_LLM_BASE_URL: 'https://llm.test/v1',
  WORKER_LLM_API_KEY: 'k',
  WORKER_GIT_TOKEN: 'g',
};

function env(
  overrides: Record<string, string> = {},
  omit: readonly string[] = [],
): NodeJS.ProcessEnv {
  const merged: NodeJS.ProcessEnv = { ...BASE_ENV, ...overrides };
  for (const key of omit) delete merged[key];
  return merged;
}

function configError(message: string): (error: unknown) => boolean {
  return (error: unknown) => {
    assert.ok(error instanceof WorkerConfigError);
    assert.equal(error.name, 'WorkerConfigError');
    assert.equal(error.message, message);
    return true;
  };
}

test('loadWorkerConfig applies transport defaults', () => {
  const config = loadWorkerConfig(env());
  assert.equal(config.rabbitUrl, 'amqp://x');
  assert.equal(config.prefix, 'mira');
  assert.equal(config.route, 'default');
  assert.equal(config.concurrency, 1);
  assert.match(config.workerId, /^.+-\d+$/);
  assert.equal('healthPort' in config, false);
});

test('loadWorkerConfig copies explicit transport settings', () => {
  const config = loadWorkerConfig(
    env({
      WORKER_ID: 'w-7',
      WORKER_CONCURRENCY: '4',
      MIRA_QUEUE_PREFIX: 'stage',
      WORKER_HEALTH_PORT: '8081',
    }),
  );
  assert.equal(config.workerId, 'w-7');
  assert.equal(config.concurrency, 4);
  assert.equal(config.prefix, 'stage');
  assert.equal(config.healthPort, 8081);
  assert.equal(config.route, 'default');
  assert.equal(config.rabbitUrl, 'amqp://x');
});

test('loadWorkerConfig requires RABBIT_URL', () => {
  assert.throws(
    () => loadWorkerConfig(env({}, ['RABBIT_URL'])),
    configError('RABBIT_URL is required'),
  );
});

test('loadWorkerConfig requires a valid WORKER_ROUTE', () => {
  assert.throws(
    () => loadWorkerConfig(env({}, ['WORKER_ROUTE'])),
    configError('WORKER_ROUTE is required'),
  );
  assert.throws(
    () => loadWorkerConfig(env({ WORKER_ROUTE: 'Bad' })),
    configError('WORKER_ROUTE must match ^[a-z][a-z0-9_-]{0,62}$'),
  );
});

test('loadWorkerConfig rejects concurrency outside 1..16', () => {
  for (const value of ['0', '17', '1.5', 'x'])
    assert.throws(
      () => loadWorkerConfig(env({ WORKER_CONCURRENCY: value })),
      configError('WORKER_CONCURRENCY must be an integer from 1 to 16'),
    );
});

test('loadWorkerConfig rejects a health port outside 1..65535', () => {
  assert.throws(
    () => loadWorkerConfig(env({ WORKER_HEALTH_PORT: '70000' })),
    configError('WORKER_HEALTH_PORT must be an integer from 1 to 65535'),
  );
});

test('loadWorkerConfig rejects an invalid queue prefix', () => {
  assert.throws(
    () => loadWorkerConfig(env({ MIRA_QUEUE_PREFIX: 'Mira' })),
    configError('MIRA_QUEUE_PREFIX must match ^[a-z][a-z0-9_.-]*$'),
  );
});

test('loadWorkerConfig refuses forbidden variables and allows an empty value', () => {
  for (const name of FORBIDDEN_WORKER_ENV) {
    assert.throws(
      () => loadWorkerConfig(env({ [name]: 'x' })),
      configError(`worker must not receive ${name}`),
    );
    const config = loadWorkerConfig(env({ [name]: '' }));
    assert.equal(config.rabbitUrl, 'amqp://x');
    assert.equal('healthPort' in config, false);
  }
});

test('loadWorkerConfig trims surrounding whitespace', () => {
  const config = loadWorkerConfig(env({ WORKER_ROUTE: ' default ' }));
  assert.equal(config.route, 'default');
});

test('loadWorkerConfig applies engine, git, and prompt defaults', () => {
  const config = loadWorkerConfig(env());
  assert.equal(config.engine, 'openai');
  assert.equal(config.llmBaseUrl, 'https://llm.test/v1');
  assert.equal(config.checkout, 'fresh');
  assert.equal(config.gitUsername, 'oauth2');
  assert.equal(config.gitTokenEnv, 'WORKER_GIT_TOKEN');
  assert.equal(config.llmKeyEnv, 'WORKER_LLM_API_KEY');
  assert.deepEqual(config.allowedModels, []);
  assert.equal(config.workspaceRoot, path.join(tmpdir(), 'mira-worker'));
  assert.equal('mirrorCacheDir' in config, false);
  assert.equal('opencodeProvider' in config, false);
  assert.equal('mcpConfigPath' in config, false);
});

test('loadWorkerConfig resolves MIRA_HARNESS_DIR', () => {
  assert.equal(loadWorkerConfig(env()).harnessDir, path.resolve('harness'));
  assert.equal(
    loadWorkerConfig(env({ MIRA_HARNESS_DIR: ' /data/harness ' })).harnessDir,
    path.resolve('/data/harness'),
  );
});

test('loadWorkerConfig rejects removed prompt and profile directories', () => {
  assert.throws(
    () => loadWorkerConfig(env({ WORKER_PROMPTS_DIR: 'prompts' })),
    configError(
      'WORKER_PROMPTS_DIR was removed; mount a harness and set MIRA_HARNESS_DIR (docs/03-reference/harness.md)',
    ),
  );
  assert.throws(
    () => loadWorkerConfig(env({ MIRA_PROFILES_DIR: 'profiles' })),
    configError(
      'MIRA_PROFILES_DIR was removed from the worker; put stack advice into a harness pack prompt (docs/03-reference/harness.md)',
    ),
  );
  assert.equal(
    loadWorkerConfig(env({ WORKER_PROMPTS_DIR: '  ' })).harnessDir,
    path.resolve('harness'),
  );
});

test('loadWorkerConfig accepts an LLM key file and requires one of the two', () => {
  const fromFile = env({}, ['WORKER_LLM_API_KEY']);
  fromFile['WORKER_LLM_API_KEY_FILE'] = '/run/secrets/k';
  assert.equal(loadWorkerConfig(fromFile).llmKeyEnv, 'WORKER_LLM_API_KEY');
  assert.throws(
    () => loadWorkerConfig(env({}, ['WORKER_LLM_API_KEY'])),
    configError('WORKER_LLM_API_KEY or WORKER_LLM_API_KEY_FILE is required'),
  );
});

test('loadWorkerConfig accepts a git token file and requires one of the two', () => {
  const fromFile = env({}, ['WORKER_GIT_TOKEN']);
  fromFile['WORKER_GIT_TOKEN_FILE'] = '/run/secrets/git';
  assert.equal(loadWorkerConfig(fromFile).gitTokenEnv, 'WORKER_GIT_TOKEN');
  assert.throws(
    () => loadWorkerConfig(env({}, ['WORKER_GIT_TOKEN'])),
    configError('WORKER_GIT_TOKEN or WORKER_GIT_TOKEN_FILE is required'),
  );
});

test('loadWorkerConfig requires a known WORKER_ENGINE', () => {
  assert.throws(
    () => loadWorkerConfig(env({}, ['WORKER_ENGINE'])),
    configError('WORKER_ENGINE is required'),
  );
  assert.throws(
    () => loadWorkerConfig(env({ WORKER_ENGINE: 'gemini' })),
    configError('WORKER_ENGINE must be one of openai, anthropic, cursor, opencode, cli'),
  );
});

test('loadWorkerConfig requires an http(s) base URL for openai', () => {
  assert.throws(
    () => loadWorkerConfig(env({}, ['WORKER_LLM_BASE_URL'])),
    configError('WORKER_LLM_BASE_URL is required for engine openai'),
  );
  assert.throws(
    () => loadWorkerConfig(env({ WORKER_LLM_BASE_URL: 'ftp://x' })),
    configError('WORKER_LLM_BASE_URL must be an http(s) URL'),
  );
});

test('loadWorkerConfig allows anthropic without a base URL', () => {
  const config = loadWorkerConfig(env({ WORKER_ENGINE: 'anthropic' }, ['WORKER_LLM_BASE_URL']));
  assert.equal(config.engine, 'anthropic');
  assert.equal('llmBaseUrl' in config, false);
});

test('loadWorkerConfig accepts cli without a base URL', () => {
  const config = loadWorkerConfig(env({ WORKER_ENGINE: 'cli' }, ['WORKER_LLM_BASE_URL']));
  assert.equal(config.engine, 'cli');
});

test('loadWorkerConfig allows cli without a model API key', () => {
  const config = loadWorkerConfig(
    env({ WORKER_ENGINE: 'cli' }, ['WORKER_LLM_BASE_URL', 'WORKER_LLM_API_KEY']),
  );
  assert.equal(config.engine, 'cli');
  assert.equal(config.llmKeyEnv, 'WORKER_LLM_API_KEY');
});

test('loadWorkerConfig accepts cursor without a base URL', () => {
  const config = loadWorkerConfig(env({ WORKER_ENGINE: 'cursor' }, ['WORKER_LLM_BASE_URL']));
  assert.equal(config.engine, 'cursor');
  assert.equal('llmBaseUrl' in config, false);
});

test('loadWorkerConfig requires WORKER_OPENCODE_PROVIDER for opencode', () => {
  assert.throws(
    () => loadWorkerConfig(env({ WORKER_ENGINE: 'opencode' }, ['WORKER_LLM_BASE_URL'])),
    configError('WORKER_OPENCODE_PROVIDER is required for engine opencode'),
  );
});

test('loadWorkerConfig rejects removed engine env names', () => {
  assert.throws(
    () => loadWorkerConfig(env({ WORKER_PROVIDER: 'openai' })),
    configError('WORKER_PROVIDER was renamed to WORKER_ENGINE'),
  );
  assert.throws(
    () => loadWorkerConfig(env({ WORKER_OPENAI_PROFILE: 'deepseek' })),
    configError(
      'WORKER_OPENAI_PROFILE was removed; set request params in a harness pack (docs/03-reference/harness.md)',
    ),
  );
  assert.equal(loadWorkerConfig(env({ WORKER_OPENAI_PROFILE: '' })).engine, 'openai');
});

test('loadWorkerConfig requires a mirror cache dir only for mirror checkout', () => {
  assert.throws(
    () => loadWorkerConfig(env({ MIRA_CHECKOUT: 'mirror' })),
    configError('MIRA_CHECKOUT_CACHE_DIR is required when MIRA_CHECKOUT=mirror'),
  );
  const config = loadWorkerConfig(
    env({ MIRA_CHECKOUT: 'mirror', MIRA_CHECKOUT_CACHE_DIR: '/cache' }),
  );
  assert.equal(config.checkout, 'mirror');
  assert.equal(config.mirrorCacheDir, '/cache');
});

test('loadWorkerConfig splits WORKER_MODELS and drops empty items', () => {
  assert.deepEqual(loadWorkerConfig(env({ WORKER_MODELS: ' a, ,b ' })).allowedModels, ['a', 'b']);
});

test('loadWorkerConfig rejects MIRA_MCP_CONFIG', () => {
  assert.throws(
    () => loadWorkerConfig(env({ MIRA_MCP_CONFIG: '/etc/mcp.yml' })),
    configError(
      'MIRA_MCP_CONFIG was removed; declare MCP servers in a harness pack (docs/03-reference/harness.md)',
    ),
  );
});
