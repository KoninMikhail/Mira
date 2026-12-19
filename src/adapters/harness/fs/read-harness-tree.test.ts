/** Read a harness directory into plain data. Meaning is checked later. */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { HarnessError } from '../../../worker/ports/harness.ts';
import { readHarnessTree } from './read-harness-tree.ts';

function write(dir: string, relative: string, text: string): void {
  const file = path.join(dir, ...relative.split('/'));
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

async function withDir(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(path.join(tmpdir(), 'mira-harness-'));
  try {
    await run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('readHarnessTree reads the manifest, pack.yml, and present files', async () => {
  await withDir(async (dir) => {
    write(dir, 'harness.yml', 'version: 1\ndefault: default\n');
    write(dir, 'default/pack.yml', 'review:\n  attempts: 3\n');
    write(dir, 'default/system/review.md', 'S');
    write(dir, 'default/prompts/review.md', 'P');
    assert.deepEqual(await readHarnessTree(dir), {
      manifest: { version: 1, default: 'default' },
      packs: {
        default: {
          config: { review: { attempts: 3 } },
          files: { 'system/review.md': 'S', 'prompts/review.md': 'P' },
        },
      },
    });
  });
});

test('readHarnessTree keeps a missing pack.yml undefined and an empty one null', async () => {
  await withDir(async (dir) => {
    write(dir, 'harness.yml', 'version: 1\ndefault: missing\n');
    write(dir, 'missing/system/review.md', 'S');
    write(dir, 'empty/pack.yml', '');
    const result = await readHarnessTree(dir);
    assert.equal(result.packs['missing']?.config, undefined);
    assert.equal(result.packs['empty']?.config, null);
  });
});

test('readHarnessTree ignores dot directories and root files', async () => {
  await withDir(async (dir) => {
    write(dir, 'harness.yml', 'version: 1\ndefault: default\n');
    write(dir, 'default/system/review.md', 'S');
    write(dir, '.git/config', 'x');
    write(dir, 'README.md', 'hi');
    const result = await readHarnessTree(dir);
    assert.deepEqual(Object.keys(result.packs), ['default']);
  });
});

test('readHarnessTree reports a missing harness.yml', async () => {
  await withDir(async (dir) => {
    await assert.rejects(readHarnessTree(dir), (error: unknown) => {
      assert.ok(error instanceof HarnessError);
      assert.equal(error.message, `harness: harness.yml not found in ${dir}`);
      return true;
    });
  });
});

test('readHarnessTree prefixes a harness.yml syntax error', async () => {
  await withDir(async (dir) => {
    write(dir, 'harness.yml', 'version: [1');
    await assert.rejects(readHarnessTree(dir), (error: unknown) => {
      assert.ok(error instanceof HarnessError);
      assert.ok(error.message.startsWith('harness: harness.yml: '));
      return true;
    });
  });
});

test('readHarnessTree reads a home directory and digests its files', async () => {
  await withDir(async (dir) => {
    write(dir, 'harness.yml', 'version: 1\ndefault: p\n');
    write(dir, 'p/home/.tool/settings.json', '{}');
    write(dir, 'p/home/a.txt', 'A');
    const first = await readHarnessTree(dir);
    const home = first.packs['p']?.home;
    assert.ok(home);
    assert.equal(home.dir, path.join(dir, 'p', 'home'));
    assert.match(home.digest, /^[0-9a-f]{64}$/);
    const second = await readHarnessTree(dir);
    assert.equal(second.packs['p']?.home?.digest, home.digest);
    write(dir, 'p/home/a.txt', 'B');
    const changed = await readHarnessTree(dir);
    assert.notEqual(changed.packs['p']?.home?.digest, home.digest);
  });
});

test('readHarnessTree omits home when the pack has no home directory', async () => {
  await withDir(async (dir) => {
    write(dir, 'harness.yml', 'version: 1\ndefault: p\n');
    write(dir, 'p/system/review.md', 'S');
    const pack = (await readHarnessTree(dir)).packs['p'];
    assert.ok(pack);
    assert.equal(Object.hasOwn(pack, 'home'), false);
  });
});

test('readHarnessTree rejects a pack home that is a file', async () => {
  await withDir(async (dir) => {
    write(dir, 'harness.yml', 'version: 1\ndefault: p\n');
    write(dir, 'p/home', 'not a directory');
    await assert.rejects(readHarnessTree(dir), (error: unknown) => {
      assert.ok(error instanceof HarnessError);
      assert.equal(error.message, 'harness: pack "p": home must be a directory');
      return true;
    });
  });
});

test('readHarnessTree reads an optional agent prompt and omits it when absent', async () => {
  await withDir(async (dir) => {
    write(dir, 'harness.yml', 'version: 1\ndefault: with-agent\n');
    write(dir, 'with-agent/prompts/review-agent.md', 'agent prompt');
    write(dir, 'plain/system/review.md', 'S');
    const raw = await readHarnessTree(dir);
    assert.equal(raw.packs['with-agent']?.files['prompts/review-agent.md'], 'agent prompt');
    const plain = raw.packs['plain']?.files;
    assert.ok(plain);
    assert.equal(Object.hasOwn(plain, 'prompts/review-agent.md'), false);
  });
});

test('readHarnessTree prefixes a pack.yml syntax error', async () => {
  await withDir(async (dir) => {
    write(dir, 'harness.yml', 'version: 1\ndefault: default\n');
    write(dir, 'default/pack.yml', 'review: [');
    await assert.rejects(readHarnessTree(dir), (error: unknown) => {
      assert.ok(error instanceof HarnessError);
      assert.ok(error.message.startsWith('harness: pack "default": pack.yml: '));
      return true;
    });
  });
});
