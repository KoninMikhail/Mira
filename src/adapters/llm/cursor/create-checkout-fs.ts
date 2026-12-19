/**
 * Read-only `@cursor/sdk` FileSystem over one checkout directory.
 * `..`, `.git`, symlinks, and junctions are missing. `write` and `delete` always fail.
 */
import type { Stats } from 'node:fs';
import { lstat, readdir, readFile, realpath, stat as hostStat } from 'node:fs/promises';
import path from 'node:path';

import type {
  DirEntry,
  FileInfo,
  FileSystem,
  FSGrepQuery,
  FSGrepResult,
  GlobOptions,
  ListOptions,
} from '@cursor/sdk';
import {
  FileNotFoundError,
  InvalidGrepPatternError,
  PathError,
  ReadOnlyMountError,
} from '@cursor/sdk';

import { isPresent } from '../../../shared/lib/guards/index.ts';
import { CHECKOUT_FS_MAX_FILE_BYTES } from './checkout-fs-max-file-bytes.ts';
import { compileGlobPattern } from './compile-glob-pattern.ts';

const BINARY_PROBE_BYTES = 8000;

interface HostFile {
  readonly segments: readonly string[];
  readonly size: number;
}

interface HostNode {
  readonly host: string;
  readonly stats: Stats;
}

interface LineHit {
  readonly lineNumber: number;
  readonly line: string;
}

function comparePath(left: string, right: string): number {
  if (left < right)
    return -1;
  if (left > right)
    return 1;
  return 0;
}

/** Root is `[]`. `undefined` means the path is not usable (NUL or a `.git` segment). */
function segmentsOf(input: string | undefined): string[] | undefined {
  const raw = input ?? '';
  if (raw.includes('\0'))
    return undefined;
  const norm = path.posix.normalize(`/${raw.replaceAll('\\', '/')}`);
  const segments = norm.split('/').filter((segment) => segment.length > 0);
  if (segments.some((segment) => segment === '.git'))
    return undefined;
  return segments;
}

function toPosix(segments: readonly string[]): string {
  return `/${segments.join('/')}`;
}

function relativeTo(posix: string, scopePosix: string): string {
  if (scopePosix === '/')
    return posix.slice(1);
  const prefix = `${scopePosix}/`;
  if (posix.startsWith(prefix))
    return posix.slice(prefix.length);
  return posix.slice(1);
}

function matchesExclude(pattern: string, segments: readonly string[]): boolean {
  let regex: RegExp;
  try {
    regex = compileGlobPattern(pattern);
  } catch {
    return false;
  }
  if (!pattern.includes('/'))
    return segments.some((segment) => regex.test(segment));
  const relative = segments.join('/');
  if (regex.test(relative))
    return true;
  for (let index = 1; index < segments.length; index += 1) {
    const ancestor = segments.slice(0, index).join('/');
    if (regex.test(ancestor))
      return true;
  }
  return false;
}

function isExcluded(segments: readonly string[], excludes: readonly string[] | undefined): boolean {
  if (!isPresent(excludes))
    return false;
  return excludes.some((pattern) => matchesExclude(pattern, segments));
}

function isBinary(buffer: Buffer): boolean {
  return buffer.subarray(0, BINARY_PROBE_BYTES).includes(0);
}

function visibleFiles(
  files: readonly HostFile[],
  excludes: readonly string[] | undefined,
): HostFile[] {
  return files.filter((file) => !isExcluded(file.segments, excludes));
}

function collapse(
  files: readonly HostFile[],
  prefix: readonly string[],
  maxDepth: number,
): DirEntry[] {
  const entries: DirEntry[] = [];
  const seen = new Set<string>();
  for (const file of files) {
    const depth = file.segments.length - prefix.length;
    if (depth > maxDepth) {
      const dirPath = toPosix(file.segments.slice(0, prefix.length + maxDepth));
      if (seen.has(dirPath))
        continue;
      seen.add(dirPath);
      entries.push({ path: dirPath, kind: 'directory' });
      continue;
    }
    entries.push({ path: toPosix(file.segments), size: file.size });
  }
  entries.sort((left, right) => comparePath(left.path, right.path));
  return entries;
}

function lineHits(text: string, regex: RegExp): LineHit[] {
  const lines = text.split(/\r?\n/);
  const lastIndex = lines.length - 1;
  const hits: LineHit[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!isPresent(line))
      continue;
    if (index === lastIndex && line.length === 0)
      continue;
    if (!regex.test(line))
      continue;
    hits.push({ lineNumber: index + 1, line });
  }
  return hits;
}

export function createCheckoutFs(rootDir: string, options?: { maxFileBytes?: number }): FileSystem {
  const maxFileBytes = options?.maxFileBytes ?? CHECKOUT_FS_MAX_FILE_BYTES;
  let realRootPromise: Promise<string> | undefined;

  const realRootOf = (): Promise<string> => {
    realRootPromise ??= realpath(rootDir);
    return realRootPromise;
  };

  async function resolveHost(segments: readonly string[]): Promise<HostNode | undefined> {
    const host = path.join(await realRootOf(), ...segments);
    let real: string;
    try {
      real = await realpath(host);
    } catch {
      return undefined;
    }
    if (real !== host)
      return undefined;
    return { host, stats: await hostStat(host) };
  }

  async function walk(segments: readonly string[]): Promise<HostFile[]> {
    const root = await realRootOf();
    const files: HostFile[] = [];
    const stack: string[][] = [[...segments]];
    while (stack.length > 0) {
      const dirSegments = stack.pop();
      if (!isPresent(dirSegments))
        continue;
      const entries = await readdir(path.join(root, ...dirSegments), { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name === '.git' || entry.isSymbolicLink())
          continue;
        const child = [...dirSegments, entry.name];
        if (entry.isDirectory()) {
          stack.push(child);
          continue;
        }
        if (!entry.isFile())
          continue;
        const info = await lstat(path.join(root, ...child));
        files.push({ segments: child, size: info.size });
      }
    }
    files.sort((left, right) => comparePath(toPosix(left.segments), toPosix(right.segments)));
    return files;
  }

  function capped<T>(rows: readonly T[], limit: number | undefined): readonly T[] {
    if (!isPresent(limit))
      return rows;
    return rows.slice(0, limit);
  }

  async function* list(prefix?: string, listOptions?: ListOptions): AsyncIterable<DirEntry> {
    const segs = segmentsOf(prefix);
    if (!isPresent(segs))
      return;
    const resolved = await resolveHost(segs);
    if (!isPresent(resolved))
      return;
    if (!resolved.stats.isDirectory())
      return;
    const files = visibleFiles(await walk(segs), listOptions?.excludes);
    const maxDepth = listOptions?.maxDepth;
    if (isPresent(maxDepth) && maxDepth < 1)
      return;
    const entries = isPresent(maxDepth)
      ? collapse(files, segs, maxDepth)
      : files.map((file): DirEntry => ({ path: toPosix(file.segments), size: file.size }));
    for (const entry of capped(entries, listOptions?.limit)) yield entry;
  }

  async function stat(target: string): Promise<FileInfo> {
    const segs = segmentsOf(target);
    if (!isPresent(segs))
      return { kind: 'missing' };
    const resolved = await resolveHost(segs);
    if (!isPresent(resolved))
      return { kind: 'missing' };
    if (resolved.stats.isDirectory())
      return { kind: 'directory' };
    if (resolved.stats.isFile())
      return { kind: 'file' };
    return { kind: 'missing' };
  }

  async function* glob(
    pattern: string,
    dir?: string,
    globOptions?: GlobOptions,
  ): AsyncIterable<DirEntry> {
    let regex: RegExp;
    try {
      regex = compileGlobPattern(pattern);
    } catch {
      return;
    }
    const dirSegs = segmentsOf(dir);
    if (!isPresent(dirSegs))
      return;
    const scope = toPosix(dirSegs);
    const matches: DirEntry[] = [];
    for await (const entry of list(dir)) {
      if (entry.kind === 'directory')
        continue;
      const relative = relativeTo(entry.path, scope);
      if (!regex.test(relative))
        continue;
      matches.push(entry);
    }
    for (const entry of capped(matches, globOptions?.limit)) yield entry;
  }

  async function read(target: string): Promise<string | Uint8Array> {
    const segs = segmentsOf(target);
    const posix = toPosix(segs ?? []);
    if (!isPresent(segs))
      throw new FileNotFoundError(posix);
    const resolved = await resolveHost(segs);
    if (!isPresent(resolved))
      throw new FileNotFoundError(posix);
    if (!resolved.stats.isFile())
      throw new FileNotFoundError(posix);
    if (resolved.stats.size > maxFileBytes)
      throw new PathError(
        posix,
        `file too large: ${posix} (${String(resolved.stats.size)} bytes, limit ${String(maxFileBytes)})`,
      );
    const buffer = await readFile(resolved.host);
    if (isBinary(buffer))
      return new Uint8Array(buffer);
    return buffer.toString('utf8');
  }

  function globTarget(file: HostFile, globPattern: string, scopePosix: string): string | undefined {
    const basename = file.segments.at(-1);
    if (!isPresent(basename))
      return undefined;
    if (globPattern.includes('/'))
      return relativeTo(toPosix(file.segments), scopePosix);
    return basename;
  }

  async function* grep(query: FSGrepQuery): AsyncIterable<FSGrepResult> {
    let regex: RegExp;
    try {
      regex = new RegExp(query.pattern, query.caseInsensitive === true
        ? 'i'
        : '');
    } catch {
      throw new InvalidGrepPatternError(
        query.pattern,
        query.path ?? '/',
        `invalid grep pattern: ${query.pattern}`,
      );
    }

    const scope = segmentsOf(query.path);
    if (!isPresent(scope))
      return;
    const resolved = await resolveHost(scope);
    if (!isPresent(resolved))
      return;

    let candidates: HostFile[];
    if (resolved.stats.isFile())
      candidates = [{ segments: scope, size: resolved.stats.size }];
    else if (resolved.stats.isDirectory())
      candidates = visibleFiles(await walk(scope), query.excludes);
    else
      return;

    const globPattern = query.glob;
    let globRegex: RegExp | undefined;
    if (isPresent(globPattern))
      try {
        globRegex = compileGlobPattern(globPattern);
      } catch {
        return;
      }

    const scopePosix = toPosix(scope);
    const root = await realRootOf();
    let hits = 0;
    const maxResults = query.maxResults;
    for (const file of candidates) {
      if (isPresent(maxResults) && hits >= maxResults)
        return;
      if (isPresent(globPattern)) {
        const target = globTarget(file, globPattern, scopePosix);
        if (!isPresent(target))
          continue;
        if (!isPresent(globRegex))
          continue;
        if (!globRegex.test(target))
          continue;
      }
      if (file.size > maxFileBytes)
        continue;
      const buffer = await readFile(path.join(root, ...file.segments));
      if (isBinary(buffer))
        continue;
      const posix = toPosix(file.segments);
      for (const hit of lineHits(buffer.toString('utf8'), regex)) {
        if (isPresent(maxResults) && hits >= maxResults)
          return;
        yield { path: posix, lineNumber: hit.lineNumber, line: hit.line };
        hits += 1;
      }
    }
  }

  function readOnlyPath(target: string): string {
    return toPosix(segmentsOf(target) ?? []);
  }

  return {
    list,
    stat,
    glob,
    read,
    grep,
    async write(target: string, _contents: string | Uint8Array): Promise<void> {
      throw new ReadOnlyMountError(readOnlyPath(target));
    },
    async delete(target: string): Promise<void> {
      throw new ReadOnlyMountError(readOnlyPath(target));
    },
  };
}
