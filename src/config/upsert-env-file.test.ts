/** Unit tests for `.env` upsert. Temp files only; no network. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { parseEnvFile } from './parse-env-file.ts';
import { upsertEnvFile } from './upsert-env-file.ts';

void test('upsertEnvFile replaces existing keys and appends new ones', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mira-env-'));
  try {
    const file = path.join(dir, '.env');
    writeFileSync(file, '# keep me\nLLM_API_KEY=old\nGITLAB_BASE_URL=https://x\n', 'utf8');
    await upsertEnvFile(file, { LLM_API_KEY: 'new-key', GITLAB_TOKEN: 'tok' });
    const text = readFileSync(file, 'utf8');
    assert.match(text, /^# keep me$/m);
    assert.match(text, /^LLM_API_KEY=new-key$/m);
    assert.match(text, /^GITLAB_BASE_URL=https:\/\/x$/m);
    assert.match(text, /^GITLAB_TOKEN=tok$/m);
    assert.equal(parseEnvFile(text)['LLM_API_KEY'], 'new-key');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
