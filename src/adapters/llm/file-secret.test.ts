import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { fileSecret } from './file-secret.ts';

test('fileSecret reads the file on every call', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'mira-secret-'));
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const path = join(dir, 'key');
  writeFileSync(path, 'one\n');
  const source = fileSecret(path, 'K_FILE');
  assert.equal(source.read(), 'one');
  writeFileSync(path, 'two');
  assert.equal(source.read(), 'two');
});

test('fileSecret rejects an empty file', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'mira-secret-'));
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const path = join(dir, 'key');
  writeFileSync(path, '');
  assert.throws(() => fileSecret(path, 'K_FILE').read(), { message: 'K_FILE is empty' });
});

test('fileSecret names the label when the file is missing', () => {
  const path = join(tmpdir(), 'mira-secret-missing', 'no-such-key');
  assert.throws(() => fileSecret(path, 'K_FILE').read(), /K_FILE/);
});
