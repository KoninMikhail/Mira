/**
 * Read-only SHA-pinned checkout behind `WorkspaceProvider`.
 * The token is never placed in argv, the remote URL, or `.git/config`.
 */
import { spawn } from 'node:child_process';
import { access, mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { isPresent } from '../../../shared/lib/guards/index.ts';
import {
  WorkspaceError,
  type OpenWorkspaceInput,
  type RepoWorkspace,
  type WorkspaceProvider,
} from '../../../worker/ports/workspace.ts';
import { buildWorkspaceDirName } from './build-workspace-dir-name.ts';
import { gcWorkspaces } from './gc-workspaces.ts';
import { gitEnv } from './git-env.ts';
import { mirrorKey } from './mirror-key.ts';
import { readRepoRules } from './repo-rules.ts';
import type { WorkspaceGcFs } from './types.ts';

const DEFAULT_TTL_MS = 6 * 60 * 60 * 1000;
const STDERR_MAX = 400;

export type GitRunner = (
  args: readonly string[],
  options: { cwd?: string; env: NodeJS.ProcessEnv; signal: AbortSignal },
) => Promise<{ code: number; stdout: string; stderr: string }>;

export interface GitWorkspaceOptions {
  root: string;
  mode: 'fresh' | 'mirror';
  mirrorCacheDir?: string;
  credential: { username: string; token: { read(): string } };
  /** Startup snapshot. Git receives only the allowlisted keys from this object. */
  env: NodeJS.ProcessEnv;
  runGit?: GitRunner;
  now?: () => Date;
  ttlMs?: number;
}

interface GitOutput {
  code: number;
  stdout: string;
  stderr: string;
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted)
    throw new WorkspaceError('aborted', 'checkout aborted');
}

function gitSubcommand(args: readonly string[]): string {
  let index = 0;
  while (index < args.length) {
    const arg = args[index];
    if (!isPresent(arg))
      break;
    if (arg === '-C' || arg === '-c') {
      index += 2;
      continue;
    }
    if (arg.startsWith('-')) {
      index += 1;
      continue;
    }
    return arg;
  }
  return 'git';
}

/** Legacy oauth2 URL redaction, then every remaining copy of the live token. */
function redactGitOutput(text: string, token: string): string {
  const stripped = text.replaceAll(/(oauth2:)[^@\s/]+(@)/g, '$1***$2');
  if (token.length === 0)
    return stripped;
  return stripped.replaceAll(token, '***');
}

function defaultGitRunner(
  args: readonly string[],
  options: { cwd?: string; env: NodeJS.ProcessEnv; signal: AbortSignal },
): Promise<GitOutput> {
  return new Promise((resolve, reject) => {
    const child = spawn('git', [...args], {
      cwd: options.cwd,
      env: options.env,
      signal: options.signal,
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (result: GitOutput): void => {
      if (settled)
        return;
      settled = true;
      resolve(result);
    };
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (error) => {
      if (options.signal.aborted) {
        finish({ code: 1, stdout, stderr });
        return;
      }
      if (settled)
        return;
      settled = true;
      reject(error);
    });
    child.on('close', (code) => {
      finish({ code: code ?? 1, stdout, stderr });
    });
  });
}

const nodeGcFs: WorkspaceGcFs = {
  async readdir(dir: string): Promise<string[]> {
    return readdir(dir);
  },
  async stat(filePath: string): Promise<{ mtimeMs: number }> {
    const info = await stat(filePath);
    return { mtimeMs: info.mtimeMs };
  },
  rm,
};

async function pathExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function linkAlternates(dir: string, mirror: string): Promise<void> {
  const info = path.join(dir, '.git', 'objects', 'info');
  await mkdir(info, { recursive: true });
  await writeFile(path.join(info, 'alternates'), `${path.join(mirror, 'objects')}\n`, 'utf8');
}

class GitRepoWorkspace implements RepoWorkspace {
  readonly dir: string;
  readonly headSha: string;
  readonly #loadDiff: () => Promise<string>;
  #diff: Promise<string> | undefined;
  #disposed = false;

  constructor(options: { dir: string; headSha: string; loadDiff: () => Promise<string> }) {
    this.dir = options.dir;
    this.headSha = options.headSha;
    this.#loadDiff = options.loadDiff;
  }

  diff(): Promise<string> {
    if (!isPresent(this.#diff))
      this.#diff = this.#loadDiff();
    return this.#diff;
  }

  readRules(maxBytes: number): Promise<string> {
    return readRepoRules(this.dir, maxBytes);
  }

  async dispose(): Promise<void> {
    if (this.#disposed)
      return;
    this.#disposed = true;
    await rm(this.dir, { recursive: true, force: true });
  }
}

export class GitWorkspaceProvider implements WorkspaceProvider {
  readonly #root: string;
  readonly #mode: 'fresh' | 'mirror';
  readonly #mirrorCacheDir: string | undefined;
  readonly #credential: { username: string; token: { read(): string } };
  readonly #env: NodeJS.ProcessEnv;
  readonly #runGit: GitRunner;
  readonly #now: () => Date;
  readonly #ttlMs: number;

  constructor(options: GitWorkspaceOptions) {
    this.#root = options.root;
    this.#mode = options.mode;
    this.#mirrorCacheDir = options.mirrorCacheDir;
    this.#credential = options.credential;
    this.#env = options.env;
    this.#runGit = options.runGit ?? defaultGitRunner;
    this.#now = options.now ?? (() => new Date());
    this.#ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  }

  async open(input: OpenWorkspaceInput): Promise<RepoWorkspace> {
    const { signal } = input;
    throwIfAborted(signal);
    const dir = path.join(
      this.#root,
      buildWorkspaceDirName({
        projectId: input.target.projectId,
        mrIid: input.target.mrIid,
        now: this.#now(),
      }),
    );
    const headSha = input.repo.diffRefs.headSha;
    const baseSha = input.repo.diffRefs.baseSha;

    try {
      if (this.#mode === 'mirror')
        await this.#prepareMirror(dir, input, signal);
      else
        await this.#prepareFresh(dir, input, signal);
      await this.#requireCommit(dir, headSha, signal);
      await this.#requireCommit(dir, baseSha, signal);
      await this.#git(
        ['-C', dir, '-c', 'advice.detachedHead=false', 'checkout', '--quiet', '--detach', headSha],
        signal,
      );
    } catch (error) {
      await rm(dir, { recursive: true, force: true });
      throwIfAborted(signal);
      throw error;
    }

    return new GitRepoWorkspace({
      dir,
      headSha,
      loadDiff: () => this.#diff(dir, baseSha, headSha, signal),
    });
  }

  async sweep(): Promise<number> {
    const removed = await gcWorkspaces({
      rootDir: this.#root,
      ttlMs: this.#ttlMs,
      now: this.#now(),
      fs: nodeGcFs,
    });
    return removed.length;
  }

  async #prepareFresh(dir: string, input: OpenWorkspaceInput, signal: AbortSignal): Promise<void> {
    const baseSha = input.repo.diffRefs.baseSha;
    const headSha = input.repo.diffRefs.headSha;
    await this.#git(['init', '--quiet', dir], signal);
    await this.#git(['-C', dir, 'remote', 'add', 'origin', input.repo.httpUrl], signal);
    await this.#fetchWithFallback({
      prefix: ['-C', dir],
      signal,
      baseSha,
      headSha,
      targetBranch: input.repo.targetBranch,
      sourceBranch: input.repo.sourceBranch,
      shaFlags: ['--quiet', '--no-tags', '--filter=blob:none', '--depth=1'],
      branchFlags: ['--quiet', '--no-tags', '--filter=blob:none'],
    });
  }

  async #prepareMirror(dir: string, input: OpenWorkspaceInput, signal: AbortSignal): Promise<void> {
    const cache = this.#mirrorCacheDir;
    if (!isPresent(cache))
      throw new WorkspaceError('checkout', 'mirrorCacheDir is required when mode is mirror');

    const mirror = path.join(cache, `${mirrorKey(input.repo.httpUrl)}.git`);
    if (!(await pathExists(mirror))) {
      await this.#git(['init', '--bare', '--quiet', mirror], signal);
      await this.#git(
        [`--git-dir=${mirror}`, 'remote', 'add', 'origin', input.repo.httpUrl],
        signal,
      );
    }
    await this.#fetchWithFallback({
      prefix: [`--git-dir=${mirror}`],
      signal,
      baseSha: input.repo.diffRefs.baseSha,
      headSha: input.repo.diffRefs.headSha,
      targetBranch: input.repo.targetBranch,
      sourceBranch: input.repo.sourceBranch,
      shaFlags: ['--quiet', '--no-tags', '--no-write-fetch-head', '--filter=blob:none'],
      branchFlags: ['--quiet', '--no-tags', '--no-write-fetch-head', '--filter=blob:none'],
    });
    await this.#git(['init', '--quiet', dir], signal);
    await linkAlternates(dir, mirror);
    // The mirror is blobless. The worktree needs a promisor remote so checkout
    // can fetch missing blobs; alternates alone leave the files unread.
    await this.#git(['-C', dir, 'remote', 'add', 'origin', input.repo.httpUrl], signal);
    await this.#git(['-C', dir, 'config', 'remote.origin.promisor', 'true'], signal);
    await this.#git(['-C', dir, 'config', 'remote.origin.partialclonefilter', 'blob:none'], signal);
  }

  async #fetchWithFallback(options: {
    prefix: readonly string[];
    signal: AbortSignal;
    baseSha: string;
    headSha: string;
    targetBranch: string;
    sourceBranch: string;
    shaFlags: readonly string[];
    branchFlags: readonly string[];
  }): Promise<void> {
    const bySha = await this.#run(
      [...options.prefix, 'fetch', ...options.shaFlags, 'origin', options.baseSha, options.headSha],
      options.signal,
    );
    if (bySha.code === 0)
      return;
    throwIfAborted(options.signal);
    await this.#git(
      [
        ...options.prefix,
        'fetch',
        ...options.branchFlags,
        'origin',
        options.targetBranch,
        options.sourceBranch,
      ],
      options.signal,
    );
  }

  async #requireCommit(dir: string, sha: string, signal: AbortSignal): Promise<void> {
    const result = await this.#run(['-C', dir, 'cat-file', '-e', `${sha}^{commit}`], signal);
    if (result.code === 0)
      return;
    throwIfAborted(signal);
    throw new WorkspaceError('missing-sha', `commit ${sha} is not reachable from origin`);
  }

  async #diff(dir: string, baseSha: string, headSha: string, signal: AbortSignal): Promise<string> {
    const result = await this.#git(
      ['-C', dir, 'diff', '--no-color', '--no-ext-diff', baseSha, headSha],
      signal,
    );
    return result.stdout;
  }

  async #git(args: readonly string[], signal: AbortSignal): Promise<GitOutput> {
    const result = await this.#run(args, signal);
    if (result.code === 0)
      return result;
    throwIfAborted(signal);
    const detail = redactGitOutput(result.stderr, this.#credential.token.read()).slice(
      0,
      STDERR_MAX,
    );
    throw new WorkspaceError('checkout', `git ${gitSubcommand(args)} failed: ${detail}`);
  }

  async #run(args: readonly string[], signal: AbortSignal): Promise<GitOutput> {
    throwIfAborted(signal);
    const token = this.#credential.token.read();
    const env = gitEnv(this.#env, { username: this.#credential.username, token });
    try {
      const result = await this.#runGit(args, { env, signal });
      throwIfAborted(signal);
      return result;
    } catch (error) {
      throwIfAborted(signal);
      if (error instanceof WorkspaceError)
        throw error;
      const message = error instanceof Error
        ? error.message
        : String(error);
      throw new WorkspaceError(
        'checkout',
        `git ${gitSubcommand(args)} failed: ${redactGitOutput(message, token).slice(0, STDERR_MAX)}`,
        { cause: error },
      );
    }
  }
}
