/** Unit tests for filling env from a `.env` file. Temp files only; no network. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { applyEnvFileIfPresent } from './apply-env-file-if-present.ts';

void test('applyEnvFileIfPresent fills missing keys and does not override set ones', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mira-env-'));
  try {
    const file = path.join(dir, '.env');
    writeFileSync(file, 'LLM_API_KEY=from-file\nGITLAB_TOKEN=file-token\n', 'utf8');
    const env: NodeJS.ProcessEnv = { LLM_API_KEY: 'already' };
    assert.equal(applyEnvFileIfPresent(file, env), true);
    assert.equal(env['LLM_API_KEY'], 'already');
    assert.equal(env['GITLAB_TOKEN'], 'file-token');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

void test('applyEnvFileIfPresent no-ops when the file is missing', () => {
  const env: NodeJS.ProcessEnv = {};
  assert.equal(applyEnvFileIfPresent(path.join(tmpdir(), 'mira-missing-env-nope'), env), false);
  assert.deepEqual(env, {});
});
