/** Read-only checkout FileSystem: containment, order, and the SDK error types. */
import assert from 'node:assert/strict';
import { symlinkSync } from 'node:fs';
import { mkdir, mkdtemp, rm, stat as hostStat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { TestContext } from 'node:test';
import { after, before, describe, test } from 'node:test';

import type { DirEntry, FileSystem, FSGrepResult } from '@cursor/sdk';
import {
  FileNotFoundError,
  InvalidGrepPatternError,
  PathError,
  ReadOnlyMountError,
} from '@cursor/sdk';

import { createCheckoutFs } from './create-checkout-fs.ts';

const ROOT_FILES = [
  '/README.md',
  '/big.txt',
  '/bin.dat',
  '/docs-x.md',
  '/docs/guide.md',
  '/src/a.ts',
  '/src/c.js',
  '/src/nested/b.ts',
];

const TEXT_FILE = 'export const a = 1;\nconst needle = 2;\n';

const NEEDLE_HITS: FSGrepResult[] = [
  { path: '/src/a.ts', lineNumber: 2, line: 'const needle = 2;' },
  { path: '/src/nested/b.ts', lineNumber: 1, line: 'needle' },
];

async function collect<T>(iter: AsyncIterable<T>): Promise<T[]> {
  const rows: T[] = [];
  for await (const row of iter) rows.push(row);
  return rows;
}

function paths(entries: ReadonlyArray<{ path: string }>): string[] {
  return entries.map((entry) => entry.path);
}

async function rejects(
  run: () => Promise<unknown>,
  ctor: new (...args: never[]) => Error,
  message: string,
): Promise<void> {
  await assert.rejects(run, (error: unknown) => {
    assert.ok(error instanceof ctor);
    assert.equal(error.message, message);
    return true;
  });
}

async function writeFixture(root: string, outside: string): Promise<boolean> {
  await mkdir(path.join(root, 'src', 'nested'), { recursive: true });
  await mkdir(path.join(root, 'docs'), { recursive: true });
  await mkdir(path.join(root, '.git'), { recursive: true });
  await mkdir(outside, { recursive: true });
  await writeFile(path.join(root, 'README.md'), 'hello\nworld\n');
  await writeFile(path.join(root, 'src', 'a.ts'), TEXT_FILE);
  await writeFile(path.join(root, 'src', 'nested', 'b.ts'), 'needle\n');
  await writeFile(path.join(root, 'src', 'c.js'), 'x\n');
  await writeFile(path.join(root, 'docs-x.md'), 'x');
  await writeFile(path.join(root, 'docs', 'guide.md'), 'Needle here\n');
  await writeFile(path.join(root, 'bin.dat'), Buffer.from([0x00, 0x01, 0x02]));
  await writeFile(path.join(root, 'big.txt'), 'a'.repeat(2000));
  await writeFile(path.join(root, '.git', 'config'), '[core]\n');
  await writeFile(path.join(outside, 'secret.txt'), 'TOPSECRET\n');
  try {
    symlinkSync(outside, path.join(root, 'link-dir'), 'junction');
    return true;
  } catch {
    return false;
  }
}

function skipWithoutLinks(t: TestContext, linkOk: boolean): boolean {
  if (linkOk)
    return false;
  t.skip('symlinks not permitted on this host');
  return true;
}

describe('createCheckoutFs', () => {
  let base = '';
  let root = '';
  let linkOk = false;
  let fs: FileSystem = createCheckoutFs('', { maxFileBytes: 1000 });

  before(async () => {
    base = await mkdtemp(path.join(tmpdir(), 'mira-cfs-'));
    root = path.join(base, 'repo');
    const outside = path.join(base, 'outside');
    await mkdir(root);
    linkOk = await writeFixture(root, outside);
    fs = createCheckoutFs(root, { maxFileBytes: 1000 });
  });

  after(async () => {
    if (base.length === 0)
      return;
    await rm(base, { recursive: true, force: true });
  });

  test('list yields regular files in plain string order', async () => {
    assert.deepEqual(paths(await collect(fs.list())), ROOT_FILES);
    assert.deepEqual(paths(await collect(fs.list(''))), ROOT_FILES);
    const listed = await collect(fs.list('/'));
    assert.deepEqual(paths(listed), ROOT_FILES);
    assert.deepEqual(
      listed.find((entry) => entry.path === '/README.md'),
      { path: '/README.md', size: 12 },
    );
  });

  test('list under /src accepts a slash or a bare prefix', async () => {
    const expected = ['/src/a.ts', '/src/c.js', '/src/nested/b.ts'];
    assert.deepEqual(paths(await collect(fs.list('/src'))), expected);
    assert.deepEqual(paths(await collect(fs.list('src'))), expected);
  });

  test('list maxDepth 1 collapses deeper files into directories', async () => {
    const entries = await collect(fs.list('/', { maxDepth: 1 }));
    const expected: DirEntry[] = [
      { path: '/README.md', size: 12 },
      { path: '/big.txt', size: 2000 },
      { path: '/bin.dat', size: 3 },
      { path: '/docs', kind: 'directory' },
      { path: '/docs-x.md', size: 1 },
      { path: '/src', kind: 'directory' },
    ];
    assert.deepEqual(entries, expected);
  });

  test('list maxDepth 1 under /src keeps files and one nested directory', async () => {
    const entries = await collect(fs.list('/src', { maxDepth: 1 }));
    assert.deepEqual(paths(entries), ['/src/a.ts', '/src/c.js', '/src/nested']);
    assert.deepEqual(
      entries.find((entry) => entry.path === '/src/nested'),
      { path: '/src/nested', kind: 'directory' },
    );
  });

  test('list maxDepth 0 yields nothing', async () => {
    assert.deepEqual(await collect(fs.list('/', { maxDepth: 0 })), []);
  });

  test('list excludes a slash-free glob against any segment', async () => {
    assert.deepEqual(paths(await collect(fs.list('/', { excludes: ['*.md'] }))), [
      '/big.txt',
      '/bin.dat',
      '/src/a.ts',
      '/src/c.js',
      '/src/nested/b.ts',
    ]);
  });

  test('list excludes a directory name at any depth', async () => {
    assert.deepEqual(paths(await collect(fs.list('/', { excludes: ['src'] }))), [
      '/README.md',
      '/big.txt',
      '/bin.dat',
      '/docs-x.md',
      '/docs/guide.md',
    ]);
  });

  test('list excludes a slash pattern and keeps siblings', async () => {
    const listed = paths(await collect(fs.list('/', { excludes: ['src/nested/**'] })));
    assert.equal(listed.includes('/src/nested/b.ts'), false);
    assert.equal(listed.includes('/src/a.ts'), true);
  });

  test('list limit keeps the first sorted entries', async () => {
    assert.deepEqual(paths(await collect(fs.list('/', { limit: 2 }))), ['/README.md', '/big.txt']);
    assert.deepEqual(paths(await collect(fs.list('/', { limit: 0 }))), []);
  });

  test('list of a file, a missing path, or .git is empty', async () => {
    assert.deepEqual(await collect(fs.list('/README.md')), []);
    assert.deepEqual(await collect(fs.list('/nope')), []);
    assert.deepEqual(await collect(fs.list('/.git')), []);
  });

  test('junctions are absent from list', async (t) => {
    if (skipWithoutLinks(t, linkOk))
      return;
    const listed = paths(await collect(fs.list()));
    assert.equal(
      listed.some((entry) => entry.startsWith('/link-dir')),
      false,
    );
  });

  test('stat reports the root, a directory, and a file', async () => {
    assert.deepEqual(await fs.stat('/'), { kind: 'directory' });
    assert.deepEqual(await fs.stat(''), { kind: 'directory' });
    assert.deepEqual(await fs.stat('/src'), { kind: 'directory' });
    assert.deepEqual(await fs.stat('/src/a.ts'), { kind: 'file' });
  });

  test('stat reports missing for unknown, .git, and parent escapes', async () => {
    assert.deepEqual(await fs.stat('/nope'), { kind: 'missing' });
    assert.deepEqual(await fs.stat('/.git'), { kind: 'missing' });
    assert.deepEqual(await fs.stat('/.git/config'), { kind: 'missing' });
    assert.deepEqual(await fs.stat('/../outside/secret.txt'), { kind: 'missing' });
  });

  test('stat reports a junction and its target as missing', async (t) => {
    if (skipWithoutLinks(t, linkOk))
      return;
    assert.deepEqual(await fs.stat('/link-dir'), { kind: 'missing' });
    assert.deepEqual(await fs.stat('/link-dir/secret.txt'), { kind: 'missing' });
  });

  test('read returns text for posix and windows separators', async () => {
    assert.equal(await fs.read('/src/a.ts'), TEXT_FILE);
    assert.equal(await fs.read('src/a.ts'), TEXT_FILE);
    assert.equal(await fs.read('\\src\\a.ts'), TEXT_FILE);
  });

  test('read returns binary files as Uint8Array', async () => {
    const value = await fs.read('/bin.dat');
    assert.ok(value instanceof Uint8Array);
    assert.deepEqual([...value], [0, 1, 2]);
  });

  test('read rejects a directory and a missing file', async () => {
    await rejects(() => fs.read('/src'), FileNotFoundError, 'not found: /src');
    await rejects(() => fs.read('/nope'), FileNotFoundError, 'not found: /nope');
  });

  test('read rejects a file above maxFileBytes', async () => {
    await assert.rejects(
      () => fs.read('/big.txt'),
      (error: unknown) => {
        assert.ok(error instanceof PathError);
        assert.equal(error instanceof FileNotFoundError, false);
        assert.equal(error.message, 'file too large: /big.txt (2000 bytes, limit 1000)');
        return true;
      },
    );
  });

  test('read hides .git and does not climb out of the checkout', async () => {
    await rejects(() => fs.read('/.git/config'), FileNotFoundError, 'not found: /');
    await rejects(() => fs.read('/../../etc/passwd'), FileNotFoundError, 'not found: /etc/passwd');
  });

  test('read rejects a file reached through a junction', async (t) => {
    if (skipWithoutLinks(t, linkOk))
      return;
    await rejects(
      () => fs.read('/link-dir/secret.txt'),
      FileNotFoundError,
      'not found: /link-dir/secret.txt',
    );
  });

  test('glob **/*.ts returns typescript files in order', async () => {
    assert.deepEqual(paths(await collect(fs.glob('**/*.ts'))), ['/src/a.ts', '/src/nested/b.ts']);
  });

  test('glob is relative to dir and * does not cross segments', async () => {
    assert.deepEqual(paths(await collect(fs.glob('*.ts', '/src'))), ['/src/a.ts']);
    assert.deepEqual(paths(await collect(fs.glob('*.md'))), ['/README.md', '/docs-x.md']);
  });

  test('glob limit keeps the first match', async () => {
    assert.deepEqual(paths(await collect(fs.glob('**/*.ts', '/', { limit: 1 }))), ['/src/a.ts']);
  });

  test('grep returns hits ordered by path then line', async () => {
    assert.deepEqual(await collect(fs.grep({ pattern: 'needle' })), NEEDLE_HITS);
  });

  test('grep caseInsensitive includes the guide before the source hits', async () => {
    assert.deepEqual(await collect(fs.grep({ pattern: 'needle', caseInsensitive: true })), [
      { path: '/docs/guide.md', lineNumber: 1, line: 'Needle here' },
      ...NEEDLE_HITS,
    ]);
  });

  test('grep honors glob, a file path, and a directory path', async () => {
    assert.deepEqual(await collect(fs.grep({ pattern: 'needle', glob: '*.ts' })), NEEDLE_HITS);
    assert.deepEqual(await collect(fs.grep({ pattern: 'needle', path: '/src/nested/b.ts' })), [
      NEEDLE_HITS[1],
    ]);
    assert.deepEqual(await collect(fs.grep({ pattern: 'needle', path: '/src' })), NEEDLE_HITS);
  });

  test('grep maxResults stops after the first hit', async () => {
    assert.deepEqual(await collect(fs.grep({ pattern: 'needle', maxResults: 1 })), [
      NEEDLE_HITS[0],
    ]);
  });

  test('grep excludes drop a matching directory segment', async () => {
    assert.deepEqual(await collect(fs.grep({ pattern: 'needle', excludes: ['nested'] })), [
      NEEDLE_HITS[0],
    ]);
  });

  test('grep skips files above the size cap and binary files', async () => {
    const hits = await collect(fs.grep({ pattern: 'a' }));
    assert.equal(
      hits.some((hit) => hit.path === '/big.txt'),
      false,
    );
    assert.equal(
      hits.some((hit) => hit.path === '/bin.dat'),
      false,
    );
  });

  test('grep rejects an invalid regular expression', async () => {
    await rejects(
      () => collect(fs.grep({ pattern: '(' })),
      InvalidGrepPatternError,
      'invalid grep pattern: (',
    );
  });

  test('grep of a missing path is empty and a junction cannot leak', async (t) => {
    assert.deepEqual(await collect(fs.grep({ pattern: 'x', path: '/nope' })), []);
    if (skipWithoutLinks(t, linkOk))
      return;
    assert.deepEqual(await collect(fs.grep({ pattern: 'TOPSECRET' })), []);
  });

  test('grep splits CRLF and drops the empty trailing line', async () => {
    const crlfBase = await mkdtemp(path.join(tmpdir(), 'mira-cfs-crlf-'));
    try {
      const crlfRoot = path.join(crlfBase, 'repo');
      await mkdir(crlfRoot);
      await writeFile(path.join(crlfRoot, 'w.txt'), 'one\r\ntwo\r\n');
      const crlfFs = createCheckoutFs(crlfRoot, { maxFileBytes: 1000 });
      assert.deepEqual(await collect(crlfFs.grep({ pattern: 'two' })), [
        { path: '/w.txt', lineNumber: 2, line: 'two' },
      ]);
    } finally {
      await rm(crlfBase, { recursive: true, force: true });
    }
  });

  test('write and delete always throw and leave the file in place', async () => {
    await rejects(() => fs.write('/new.txt', 'x'), ReadOnlyMountError, 'read-only mount: /new.txt');
    await rejects(() => fs.delete('/README.md'), ReadOnlyMountError, 'read-only mount: /README.md');
    const info = await hostStat(path.join(root, 'README.md'));
    assert.equal(info.isFile(), true);
    assert.equal(info.size, 12);
  });
});
