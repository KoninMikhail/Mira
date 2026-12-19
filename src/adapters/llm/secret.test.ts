/** Secret sources re-read env and files on every call. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { secretFromEnv } from './secret.ts';

test('secretFromEnv prefers the file over the env value', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'mira-secret-'));
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const path = join(dir, 'key');
  writeFileSync(path, 'from-file\n');
  const source = secretFromEnv('K', { K_FILE: path, K: 'env' });
  assert.equal(source.read(), 'from-file');
});

test('secretFromEnv reads the env value when no file is set', () => {
  assert.equal(secretFromEnv('K', { K: 'env' }).read(), 'env');
});

test('secretFromEnv requires a name or a file at construction', () => {
  assert.throws(() => secretFromEnv('K', {}), { message: 'K or K_FILE is required' });
});
