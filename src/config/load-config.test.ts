/** Core startup config: GitLab only. Model settings belong to the worker. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { ConfigError, loadConfig } from './load-config.ts';

const base = {
  GITLAB_BASE_URL: 'https://gitlab.example',
  GITLAB_TOKEN: 'gl-token',
};

const gitlabOnly = {
  gitlab: {
    baseUrl: 'https://gitlab.example',
    token: 'gl-token',
    webhookSecret: '',
  },
};

void test('loadConfig returns GitLab settings', () => {
  assert.deepEqual(loadConfig(base), gitlabOnly);
});

void test('loadConfig ignores LLM_* environment variables', () => {
  const config = loadConfig({
    ...base,
    LLM_API_KEY: 'k',
    LLM_MODEL: 'm',
    LLM_BASE_URL: 'https://llm.example/v1',
  });
  assert.deepEqual(config, gitlabOnly);
  assert.equal('llm' in config, false);
});

void test('loadConfig without GITLAB_TOKEN throws ConfigError', () => {
  assert.throws(
    () => loadConfig({ GITLAB_BASE_URL: 'https://gitlab.example' }),
    (err: unknown) => {
      assert.ok(err instanceof ConfigError);
      assert.equal(err.message, 'Missing required environment variable: GITLAB_TOKEN');
      return true;
    },
  );
});

void test('loadConfig without GITLAB_BASE_URL throws ConfigError', () => {
  assert.throws(
    () => loadConfig({ GITLAB_TOKEN: 'gl-token' }),
    (err: unknown) => {
      assert.ok(err instanceof ConfigError);
      assert.equal(err.message, 'Missing required environment variable: GITLAB_BASE_URL');
      return true;
    },
  );
});

void test('loadConfig reads GITLAB_WEBHOOK_SECRET', () => {
  const config = loadConfig({ ...base, GITLAB_WEBHOOK_SECRET: 's' });
  assert.equal(config.gitlab.webhookSecret, 's');
});
