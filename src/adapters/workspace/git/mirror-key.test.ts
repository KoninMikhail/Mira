import assert from 'node:assert/strict';
import { test } from 'node:test';

import { mirrorKey } from './mirror-key.ts';

void test('mirrorKey strips credentials and .git suffix', () => {
  const key = mirrorKey('https://oauth2:secret-token@gitlab.example.com/group/app.git');

  assert.doesNotMatch(key, /secret-token/);
  assert.doesNotMatch(key, /oauth2/);
  assert.match(key, /gitlab\.example\.com/);
  assert.match(key, /group-app/);
  assert.doesNotMatch(key, /\.git$/);
});

void test('mirrorKey is stable for the same host and path', () => {
  const a = mirrorKey('https://gitlab.example.com/group/app.git');
  const b = mirrorKey('https://oauth2:other@gitlab.example.com/group/app.git');

  assert.equal(a, b);
  assert.match(a, /^[A-Za-z0-9._-]+$/);
});
