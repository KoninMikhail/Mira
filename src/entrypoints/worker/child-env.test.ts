import assert from 'node:assert/strict';
/** Child-process env scrub. The real-process case restores `process.env`. */
import { execFile } from 'node:child_process';
import test from 'node:test';
import { promisify } from 'node:util';

import { scrubProcessEnv } from './child-env.ts';

const execFileAsync = promisify(execFile);

test('scrubProcessEnv removes worker, queue, and ambient SDK keys', () => {
  const env: NodeJS.ProcessEnv = {
    WORKER_LLM_API_KEY: 'a',
    WORKER_GIT_TOKEN_FILE: '/x',
    MIRA_QUEUE_PREFIX: 'm',
    RABBIT_URL: 'amqp://u:p@h',
    CURSOR_API_KEY: 'c',
    CURSOR_API_KEY_FILE: '/c',
    CURSOR_SERVICE_ACCOUNT_KEY: 's',
    GROK_BUILD_API_KEY: 'g',
    PATH: '/bin',
    HOME: '/h',
    WORKSPACE_ROOT: '/w',
    CURSOR_SDK_SANDBOX_BINARY: '/sb',
  };
  const removed = scrubProcessEnv(env);
  assert.deepEqual(removed, [
    'CURSOR_API_KEY',
    'CURSOR_API_KEY_FILE',
    'CURSOR_SERVICE_ACCOUNT_KEY',
    'GROK_BUILD_API_KEY',
    'MIRA_QUEUE_PREFIX',
    'RABBIT_URL',
    'WORKER_GIT_TOKEN_FILE',
    'WORKER_LLM_API_KEY',
  ]);
  assert.deepEqual(env, {
    PATH: '/bin',
    HOME: '/h',
    WORKSPACE_ROOT: '/w',
    CURSOR_SDK_SANDBOX_BINARY: '/sb',
  });
});

test('scrubProcessEnv is a no-op on a second call', () => {
  const env: NodeJS.ProcessEnv = { WORKER_LLM_API_KEY: 'a', PATH: '/bin' };
  scrubProcessEnv(env);
  assert.deepEqual(scrubProcessEnv(env), []);
});

test('scrubProcessEnv leaves an empty env empty', () => {
  assert.deepEqual(scrubProcessEnv({}), []);
});

test('scrubProcessEnv hides a worker key from a real child process', async () => {
  const saved = { ...process.env };
  try {
    process.env['WORKER_LLM_API_KEY'] = 'sk-child-canary';
    scrubProcessEnv(process.env);
    const { stdout } = await execFileAsync(process.execPath, [
      '-e',
      'process.stdout.write(JSON.stringify(process.env))',
    ]);
    assert.equal(stdout.includes('sk-child-canary'), false);
    const childEnv: unknown = JSON.parse(stdout);
    assert.ok(typeof childEnv === 'object' && childEnv !== null);
    assert.equal(Reflect.get(childEnv, 'WORKER_LLM_API_KEY'), undefined);
  } finally {
    for (const key of Object.keys(process.env))
      if (!Object.hasOwn(saved, key))
        delete process.env[key];
    Object.assign(process.env, saved);
  }
});
