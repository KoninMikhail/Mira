import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { readRepoRules } from './repo-rules.ts';

async function withDir(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(path.join(tmpdir(), 'mira-rules-'));
  try {
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

void test('readRepoRules returns an empty string for an empty directory', async () => {
  await withDir(async (dir) => {
    assert.equal(await readRepoRules(dir, 49_152), '');
  });
});

void test('readRepoRules formats AGENTS.md with the legacy header', async () => {
  await withDir(async (dir) => {
    await writeFile(path.join(dir, 'AGENTS.md'), 'be nice');
    assert.equal(await readRepoRules(dir, 49_152), '\n\n# Repository rules\n# AGENTS.md\nbe nice');
  });
});

void test('readRepoRules includes cursor rules in sorted path order', async () => {
  await withDir(async (dir) => {
    const rules = path.join(dir, '.cursor', 'rules');
    await mkdir(path.join(rules, 'sub'), { recursive: true });
    await writeFile(path.join(rules, 'a.mdc'), 'from-a');
    await writeFile(path.join(rules, 'sub', 'b.md'), 'from-b');

    assert.equal(
      await readRepoRules(dir, 49_152),
      '\n\n# Repository rules\n# .cursor/rules/a.mdc\nfrom-a\n\n# .cursor/rules/sub/b.md\nfrom-b',
    );
  });
});

void test('readRepoRules skips .env and .env.local under cursor rules', async () => {
  await withDir(async (dir) => {
    const rules = path.join(dir, '.cursor', 'rules');
    await mkdir(rules, { recursive: true });
    await writeFile(path.join(rules, '.env'), 'dotenv-only-secret');
    await writeFile(path.join(rules, '.env.local'), 'dotenv-local-secret');
    await writeFile(path.join(rules, 'ok.md'), 'kept-rule');

    const result = await readRepoRules(dir, 49_152);
    assert.equal(result.includes('dotenv-only-secret'), false);
    assert.equal(result.includes('dotenv-local-secret'), false);
    assert.equal(result.includes('kept-rule'), true);
  });
});

void test('readRepoRules skips a cursor rule symlink that points outside the checkout', async (t) => {
  const outside = await mkdtemp(path.join(tmpdir(), 'mira-rules-out-'));
  try {
    await writeFile(path.join(outside, 'secret.txt'), 'outside-checkout-secret');
    await withDir(async (dir) => {
      const rules = path.join(dir, '.cursor', 'rules');
      await mkdir(rules, { recursive: true });
      await writeFile(path.join(rules, 'ok.md'), 'kept-rule');
      try {
        await symlink(path.join(outside, 'secret.txt'), path.join(rules, 'leak.md'), 'file');
      } catch (error) {
        const code = error instanceof Error && 'code' in error
          ? error.code
          : undefined;
        if (code === 'EPERM') {
          t.skip('symlink is not permitted');
          return;
        }
        throw error;
      }

      const result = await readRepoRules(dir, 49_152);
      assert.equal(result.includes('outside-checkout-secret'), false);
      assert.equal(result.includes('kept-rule'), true);
    });
  } finally {
    await rm(outside, { recursive: true, force: true });
  }
});

void test('readRepoRules truncates content past the rules budget', async () => {
  await withDir(async (dir) => {
    await writeFile(path.join(dir, 'AGENTS.md'), `${'A'.repeat(49_152)}PAST-BUDGET-MARKER`);
    const result = await readRepoRules(dir, 49_152);
    assert.equal(result.endsWith('\ntruncated'), true);
    assert.equal(result.includes('PAST-BUDGET-MARKER'), false);
  });
});

void test('readRepoRules cuts the combined text at maxBytes', async () => {
  await withDir(async (dir) => {
    await writeFile(path.join(dir, 'AGENTS.md'), 'a'.repeat(100));
    const result = await readRepoRules(dir, 10);
    const combined = `# AGENTS.md\n${'a'.repeat(100)}`;
    assert.equal(result, `\n\n# Repository rules\n${combined.slice(0, 10)}\ntruncated`);
  });
});

void test('readRepoRules returns an empty string when maxBytes is 0', async () => {
  await withDir(async (dir) => {
    await writeFile(path.join(dir, 'AGENTS.md'), 'be nice');
    assert.equal(await readRepoRules(dir, 0), '');
  });
});
