/**
 * Override catalogs are read per call so a test can point `MIRA_LOCALES_DIR`
 * at a temporary directory without initializing i18next.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { readLocaleFile } from './read-locale-file.ts';

void test('readLocaleFile uses MIRA_LOCALES_DIR and falls back per missing file', () => {
  const previous = process.env['MIRA_LOCALES_DIR'];
  const dir = mkdtempSync(path.join(tmpdir(), 'mira-locales-'));
  try {
    mkdirSync(path.join(dir, 'ru'));
    writeFileSync(
      path.join(dir, 'ru', 'publisher.json'),
      JSON.stringify({ verdict: { ok: 'CUSTOM' } }),
    );
    process.env['MIRA_LOCALES_DIR'] = dir;

    const publisher = readLocaleFile<{ verdict: { ok: string } }>('ru', 'publisher');
    assert.equal(publisher.verdict.ok, 'CUSTOM');

    const presence = readLocaleFile<{ wait: string[] }>('ru', 'presence');
    assert.ok(presence.wait.length >= 20);
    assert.match(presence.wait[0] ?? '', /MR/);
  } finally {
    if (previous === undefined)
      delete process.env['MIRA_LOCALES_DIR'];
    else
      process.env['MIRA_LOCALES_DIR'] = previous;

    rmSync(dir, { recursive: true, force: true });
  }
});
