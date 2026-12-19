/**
 * Unit tests for live secret rotation. In-memory config only; file persist is
 * covered by env-file tests.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { ROTATABLE_KEYS, SecretRuntime, isRotatableKey } from './runtime-secrets.ts';

function sampleConfig() {
  return {
    gitlab: { token: 'gitlab-old' },
  };
}

void test('apply mutates config, env, hooks and persists the file', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mira-secrets-'));
  try {
    const file = path.join(dir, '.env');
    writeFileSync(file, 'GITLAB_TOKEN=gitlab-old\n', 'utf8');
    const config = sampleConfig();
    const env: NodeJS.ProcessEnv = {};
    const gitlab: string[] = [];
    const runtime = new SecretRuntime({
      config,
      envFilePath: file,
      env,
      hooks: {
        onGitlabToken: (token) => gitlab.push(token),
      },
    });

    const updated = await runtime.apply({ GITLAB_TOKEN: 'gitlab-new' });

    assert.deepEqual(updated, ['GITLAB_TOKEN']);
    assert.equal(config.gitlab.token, 'gitlab-new');
    assert.equal(env['GITLAB_TOKEN'], 'gitlab-new');
    assert.deepEqual(gitlab, ['gitlab-new']);
    assert.match(readFileSync(file, 'utf8'), /GITLAB_TOKEN=gitlab-new/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

void test('reload overrides in-memory keys from the env file', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mira-secrets-'));
  try {
    const file = path.join(dir, '.env');
    writeFileSync(file, 'LLM_API_KEY=from-disk\nGITLAB_TOKEN=gl-disk\n', 'utf8');
    const config = sampleConfig();
    const env: NodeJS.ProcessEnv = {};
    const runtime = new SecretRuntime({ config, envFilePath: file, env });
    const updated = await runtime.reload();
    assert.deepEqual(updated, ['GITLAB_TOKEN']);
    assert.deepEqual(runtime.status(), { GITLAB_TOKEN: 'set' });
    assert.equal(Object.hasOwn(env, 'LLM_API_KEY'), false);
    assert.equal(config.gitlab.token, 'gl-disk');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

void test('apply skips persistence when envFilePath is empty', async () => {
  const config = sampleConfig();
  const runtime = new SecretRuntime({ config, envFilePath: '', env: {} });
  const updated = await runtime.apply({ GITLAB_TOKEN: 'only-memory' });
  assert.deepEqual(updated, ['GITLAB_TOKEN']);
  assert.equal(config.gitlab.token, 'only-memory');
});

void test('LLM_API_KEY is not a rotatable key', () => {
  assert.equal(isRotatableKey('LLM_API_KEY'), false);
  assert.deepEqual(ROTATABLE_KEYS, ['GITLAB_TOKEN']);
});
