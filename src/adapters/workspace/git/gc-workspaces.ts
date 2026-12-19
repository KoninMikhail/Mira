/**
 * TTL garbage collection for checkout dirs under a shared root. All filesystem
 * access is injectable so unit tests never touch the real disk. Entries whose
 * names do not start with `mira-work-` are left alone (the worker root may
 * hold other files).
 */
import path from 'node:path';

import type { WorkspaceGcFs } from './types.ts';

const WORKSPACE_PREFIX = 'mira-work-';

export interface GcWorkspacesOptions {
  rootDir: string;
  ttlMs: number;
  now: Date;
  fs: WorkspaceGcFs;
}

/**
 * Remove workspace entries under `rootDir` whose name starts with `mira-work-`
 * and whose `mtimeMs` is older than `ttlMs` relative to `now`. Returns the
 * absolute paths that were removed. Missing `rootDir` is treated as empty.
 */
export async function gcWorkspaces(options: GcWorkspacesOptions): Promise<string[]> {
  const cutoff = options.now.getTime() - options.ttlMs;
  const removed: string[] = [];

  let entries: string[];
  try {
    entries = await options.fs.readdir(options.rootDir);
  } catch {
    return removed;
  }

  for (const entry of entries) {
    if (!entry.startsWith(WORKSPACE_PREFIX))
      continue;

    const fullPath = path.join(options.rootDir, entry);
    const stat = await options.fs.stat(fullPath);

    if (stat.mtimeMs < cutoff) {
      await options.fs.rm(fullPath, { recursive: true, force: true });
      removed.push(fullPath);
    }
  }

  return removed;
}
