import assert from 'node:assert/strict';
import { test } from 'node:test';

import { GIT_ENV_ALLOWLIST, gitEnv } from './git-env.ts';

const ALLOWLIST = [
  'PATH',
  'HOME',
  'LANG',
  'LC_ALL',
  'TMPDIR',
  'TEMP',
  'TMP',
  'SYSTEMROOT',
  'USERPROFILE',
  'HTTPS_PROXY',
  'HTTP_PROXY',
  'NO_PROXY',
];

function sortedKeys(env: NodeJS.ProcessEnv): string[] {
  return Object.keys(env).sort();
}

void test('gitEnv keeps allowlisted keys and puts the token only in the basic header', () => {
  const env = gitEnv(
    { PATH: '/bin', HOME: '/h', SECRET: 'x', WORKER_LLM_API_KEY: 'k', GIT_DIR: '/evil' },
    { username: 'oauth2', token: 't0k' },
  );

  assert.deepEqual(sortedKeys(env), [
    'GIT_CONFIG_COUNT',
    'GIT_CONFIG_KEY_0',
    'GIT_CONFIG_NOSYSTEM',
    'GIT_CONFIG_VALUE_0',
    'GIT_TERMINAL_PROMPT',
    'HOME',
    'PATH',
  ]);
  assert.equal(env['PATH'], '/bin');
  assert.equal(env['HOME'], '/h');
  assert.equal(env['GIT_TERMINAL_PROMPT'], '0');
  assert.equal(env['GIT_CONFIG_NOSYSTEM'], '1');
  assert.equal(env['GIT_CONFIG_COUNT'], '1');
  assert.equal(env['GIT_CONFIG_KEY_0'], 'http.extraHeader');
  assert.equal(
    env['GIT_CONFIG_VALUE_0'],
    `Authorization: Basic ${Buffer.from('oauth2:t0k').toString('base64')}`,
  );
  assert.equal(Object.hasOwn(env, 'SECRET'), false);
  assert.equal(Object.hasOwn(env, 'WORKER_LLM_API_KEY'), false);
  assert.equal(Object.hasOwn(env, 'GIT_DIR'), false);
});

void test('gitEnv without a credential omits the extraHeader config keys', () => {
  const env = gitEnv({ PATH: '/bin', HOME: '/h' }, undefined);
  const keys = Object.keys(env);

  assert.equal(env['GIT_TERMINAL_PROMPT'], '0');
  assert.equal(env['GIT_CONFIG_NOSYSTEM'], '1');
  assert.equal(
    keys.some((key) => key === 'GIT_CONFIG_COUNT' || key.startsWith('GIT_CONFIG_KEY_')),
    false,
  );
  assert.equal(
    keys.some((key) => key.startsWith('GIT_CONFIG_VALUE_')),
    false,
  );
});

void test('GIT_ENV_ALLOWLIST matches the worker interface list', () => {
  assert.deepEqual(GIT_ENV_ALLOWLIST, ALLOWLIST);
});

void test('gitEnv skips allowlisted keys whose value is undefined', () => {
  const env = gitEnv({ PATH: undefined, HOME: '/h', LANG: undefined }, undefined);

  assert.equal(Object.hasOwn(env, 'PATH'), false);
  assert.equal(Object.hasOwn(env, 'LANG'), false);
  assert.equal(env['HOME'], '/h');
});
