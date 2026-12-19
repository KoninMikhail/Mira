import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';

import { isPresent } from '../../../shared/lib/guards/index.ts';
import { gcWorkspaces } from './gc-workspaces.ts';
import type { WorkspaceGcFs } from './types.ts';

class FakeGcFs implements WorkspaceGcFs {
  readonly removed: string[] = [];
  private readonly entries: Record<string, { mtimeMs: number }>;

  constructor(entries: Record<string, { mtimeMs: number }>) {
    this.entries = { ...entries };
  }

  has(filePath: string): boolean {
    return isPresent(this.entries[filePath]);
  }

  async readdir(dir: string): Promise<string[]> {
    const prefix = `${dir}${path.sep}`;
    const names: string[] = [];
    for (const fullPath of Object.keys(this.entries))
      if (fullPath.startsWith(prefix))
        names.push(fullPath.slice(prefix.length));

    return names;
  }

  async stat(filePath: string): Promise<{ mtimeMs: number }> {
    const entry = this.entries[filePath];

    if (!isPresent(entry))
      throw new Error(`stat: ${filePath} not found`);

    return entry;
  }

  async rm(filePath: string, options?: { recursive?: boolean; force?: boolean }): Promise<void> {
    void options;
    this.removed.push(filePath);
    delete this.entries[filePath];
  }
}

void test('gcWorkspaces removes only mira-work entries older than ttlMs', async () => {
  const root = path.join(path.sep, 'tmp', 'mira');
  const now = new Date('2026-06-01T12:00:00.000Z');
  const ttlMs = 60_000;
  const stalePath = path.join(root, 'mira-work-stale');
  const freshPath = path.join(root, 'mira-work-fresh');
  const fs = new FakeGcFs({
    [stalePath]: { mtimeMs: now.getTime() - ttlMs - 1 },
    [freshPath]: { mtimeMs: now.getTime() - 1_000 },
  });

  const removed = await gcWorkspaces({ rootDir: root, ttlMs, now, fs });

  assert.deepEqual(removed, [stalePath]);
  assert.deepEqual(fs.removed, [stalePath]);
  assert.equal(fs.has(stalePath), false);
  assert.equal(fs.has(freshPath), true);
});

void test('gcWorkspaces skips other-dir even when old', async () => {
  const root = path.join(path.sep, 'tmp', 'mira');
  const now = new Date('2026-06-01T12:00:00.000Z');
  const ttlMs = 60_000;
  const otherPath = path.join(root, 'other-dir');
  const stalePath = path.join(root, 'mira-work-x');
  const freshPath = path.join(root, 'mira-work-y');
  const fs = new FakeGcFs({
    [otherPath]: { mtimeMs: now.getTime() - ttlMs - 1 },
    [stalePath]: { mtimeMs: now.getTime() - ttlMs - 1 },
    [freshPath]: { mtimeMs: now.getTime() },
  });

  const removed = await gcWorkspaces({ rootDir: root, ttlMs, now, fs });

  assert.deepEqual(removed, [stalePath]);
  assert.equal(fs.has(otherPath), true);
  assert.equal(fs.has(stalePath), false);
  assert.equal(fs.has(freshPath), true);
});
