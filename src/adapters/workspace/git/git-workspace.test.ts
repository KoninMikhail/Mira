import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readFile, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import type { RepoRef, TargetRef } from '../../../contracts/worker/context.ts';
import { sampleRepo, sampleTarget } from '../../../contracts/worker/fixtures.ts';
import { isPresent } from '../../../shared/lib/guards/index.ts';
import { WorkspaceError } from '../../../worker/ports/workspace.ts';
import {
  GIT_ENV_ALLOWLIST,
  GitWorkspaceProvider,
  buildWorkspaceDirName,
  gitEnv,
  mirrorKey,
  readRepoRules,
  type GitRunner,
} from './index.ts';

const NOW = new Date(1_700_000_000_000);
const TOKEN = 'glpat-secret';

interface GitReply {
  code: number;
  stdout?: string;
  stderr?: string;
}

class ScriptedGit {
  readonly calls: Array<{ args: string[]; env: NodeJS.ProcessEnv; cwd?: string }> = [];
  readonly #queues = new Map<string, GitReply[]>();

  push(subcommand: string, reply: GitReply): void {
    const queue = this.#queues.get(subcommand) ?? [];
    queue.push(reply);
    this.#queues.set(subcommand, queue);
  }

  runner: GitRunner = async (args, options) => {
    const recorded: { args: string[]; env: NodeJS.ProcessEnv; cwd?: string } = {
      args: [...args],
      env: options.env,
    };
    if (isPresent(options.cwd))
      recorded.cwd = options.cwd;
    this.calls.push(recorded);

    const subcommand = gitSubcommand(args);
    const reply = this.#queues.get(subcommand)?.shift();
    const code = reply?.code ?? 0;
    if (subcommand === 'init' && code === 0)
      await materializeInit(args);
    return { code, stdout: reply?.stdout ?? '', stderr: reply?.stderr ?? '' };
  };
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

async function materializeInit(args: readonly string[]): Promise<void> {
  const target = args.at(-1);
  if (!isPresent(target))
    return;
  const objects = args.includes('--bare')
    ? path.join(target, 'objects', 'info')
    : path.join(target, '.git', 'objects', 'info');
  await mkdir(objects, { recursive: true });
}

function workspacePath(root: string, target: TargetRef): string {
  return path.join(
    root,
    buildWorkspaceDirName({ projectId: target.projectId, mrIid: target.mrIid, now: NOW }),
  );
}

function providerFor(
  root: string,
  git: ScriptedGit,
  options?: { mode?: 'fresh' | 'mirror'; mirrorCacheDir?: string },
): GitWorkspaceProvider {
  const mode = options?.mode ?? 'fresh';
  const mirrorCacheDir = options?.mirrorCacheDir;
  return new GitWorkspaceProvider({
    root,
    mode,
    ...(isPresent(mirrorCacheDir)
      ? { mirrorCacheDir }
      : {}),
    credential: { username: 'oauth2', token: { read: () => TOKEN } },
    env: { PATH: 'snapshot-path', WORKER_LLM_API_KEY: 'sk-should-not-leak' },
    runGit: git.runner,
    now: () => NOW,
  });
}

async function withRoot(run: (root: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(path.join(tmpdir(), 'mira-ws-'));
  try {
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

function freshArgs(dir: string, repo: RepoRef): string[][] {
  const head = repo.diffRefs.headSha;
  const base = repo.diffRefs.baseSha;
  return [
    ['init', '--quiet', dir],
    ['-C', dir, 'remote', 'add', 'origin', repo.httpUrl],
    [
      '-C',
      dir,
      'fetch',
      '--quiet',
      '--no-tags',
      '--filter=blob:none',
      '--depth=1',
      'origin',
      base,
      head,
    ],
    ['-C', dir, 'cat-file', '-e', `${head}^{commit}`],
    ['-C', dir, 'cat-file', '-e', `${base}^{commit}`],
    ['-C', dir, '-c', 'advice.detachedHead=false', 'checkout', '--quiet', '--detach', head],
  ];
}

function assertTokenOnlyInHeader(git: ScriptedGit): void {
  const encoded = Buffer.from(`oauth2:${TOKEN}`).toString('base64');
  for (const call of git.calls) {
    assert.equal(
      call.args.some((arg) => arg.includes(TOKEN)),
      false,
    );
    assert.equal(call.env['PATH'], 'snapshot-path');
    assert.equal(call.env['WORKER_LLM_API_KEY'], undefined);
    assert.equal(call.env['GIT_CONFIG_VALUE_0']?.includes(encoded), true);
    for (const key of Object.keys(call.env)) {
      const allowed = GIT_ENV_ALLOWLIST.includes(key) || key.startsWith('GIT_');
      assert.equal(allowed, true, key);
    }
  }
}

void test('index exports the workspace surface', () => {
  assert.equal(typeof GitWorkspaceProvider, 'function');
  assert.equal(typeof gitEnv, 'function');
  assert.equal(typeof readRepoRules, 'function');
  assert.equal(typeof buildWorkspaceDirName, 'function');
  assert.equal(typeof mirrorKey, 'function');
  assert.equal(GIT_ENV_ALLOWLIST.includes('PATH'), true);
});

void test('fresh checkout pins headSha with the exact git argv', async () => {
  await withRoot(async (root) => {
    const target = sampleTarget();
    const repo = sampleRepo();
    const git = new ScriptedGit();
    const dir = workspacePath(root, target);
    const workspace = await providerFor(root, git).open({
      target,
      repo,
      signal: new AbortController().signal,
    });

    assert.equal(dir, path.join(root, 'mira-work-group-app-mr42-1700000000000'));
    assert.equal(workspace.dir, dir);
    assert.equal(workspace.headSha, target.headSha);
    assert.deepEqual(
      git.calls.map((call) => call.args),
      freshArgs(dir, repo),
    );
    assert.equal(await workspace.readRules(49_152), '');
    await workspace.dispose();
  });
});

void test('git argv never contains the token; the basic header does', async () => {
  await withRoot(async (root) => {
    const git = new ScriptedGit();
    const workspace = await providerFor(root, git).open({
      target: sampleTarget(),
      repo: sampleRepo(),
      signal: new AbortController().signal,
    });
    assertTokenOnlyInHeader(git);
    await workspace.dispose();
  });
});

void test('a failed sha fetch retries once with the target and source branches', async () => {
  await withRoot(async (root) => {
    const target = sampleTarget();
    const repo = sampleRepo();
    const git = new ScriptedGit();
    git.push('fetch', { code: 128, stderr: 'remote did not send the sha' });
    const dir = workspacePath(root, target);
    const workspace = await providerFor(root, git).open({
      target,
      repo,
      signal: new AbortController().signal,
    });

    const head = repo.diffRefs.headSha;
    const base = repo.diffRefs.baseSha;
    assert.deepEqual(
      git.calls.map((call) => call.args),
      [
        ['init', '--quiet', dir],
        ['-C', dir, 'remote', 'add', 'origin', repo.httpUrl],
        [
          '-C',
          dir,
          'fetch',
          '--quiet',
          '--no-tags',
          '--filter=blob:none',
          '--depth=1',
          'origin',
          base,
          head,
        ],
        [
          '-C',
          dir,
          'fetch',
          '--quiet',
          '--no-tags',
          '--filter=blob:none',
          'origin',
          repo.targetBranch,
          repo.sourceBranch,
        ],
        ['-C', dir, 'cat-file', '-e', `${head}^{commit}`],
        ['-C', dir, 'cat-file', '-e', `${base}^{commit}`],
        ['-C', dir, '-c', 'advice.detachedHead=false', 'checkout', '--quiet', '--detach', head],
      ],
    );
    await workspace.dispose();
  });
});

void test('a missing head commit is missing-sha and the directory is removed', async () => {
  await withRoot(async (root) => {
    const target = sampleTarget();
    const repo = sampleRepo();
    const git = new ScriptedGit();
    git.push('cat-file', { code: 1, stderr: 'not found' });
    const dir = workspacePath(root, target);

    await assert.rejects(
      () =>
        providerFor(root, git).open({
          target,
          repo,
          signal: new AbortController().signal,
        }),
      (error: unknown) => {
        assert.ok(error instanceof WorkspaceError);
        assert.equal(error.code, 'missing-sha');
        assert.equal(error.message, `commit ${target.headSha} is not reachable from origin`);
        return true;
      },
    );
    assert.equal(await exists(dir), false);
  });
});

void test('a failed checkout is redacted and the directory is removed', async () => {
  await withRoot(async (root) => {
    const target = sampleTarget();
    const git = new ScriptedGit();
    git.push('checkout', { code: 1, stderr: `fatal: x https://oauth2:${TOKEN}@h` });
    const dir = workspacePath(root, target);

    await assert.rejects(
      () =>
        providerFor(root, git).open({
          target,
          repo: sampleRepo(),
          signal: new AbortController().signal,
        }),
      (error: unknown) => {
        assert.ok(error instanceof WorkspaceError);
        assert.equal(error.code, 'checkout');
        assert.equal(error.message.startsWith('git checkout failed: '), true);
        assert.equal(error.message.includes(TOKEN), false);
        return true;
      },
    );
    assert.equal(await exists(dir), false);
  });
});

void test('an aborted signal fails before any git call', async () => {
  await withRoot(async (root) => {
    const git = new ScriptedGit();
    await assert.rejects(
      () =>
        providerFor(root, git).open({
          target: sampleTarget(),
          repo: sampleRepo(),
          signal: AbortSignal.abort(),
        }),
      (error: unknown) => {
        assert.ok(error instanceof WorkspaceError);
        assert.equal(error.code, 'aborted');
        assert.equal(error.message, 'checkout aborted');
        return true;
      },
    );
    assert.equal(git.calls.length, 0);
  });
});

void test('diff is cached and dispose is idempotent', async () => {
  await withRoot(async (root) => {
    const target = sampleTarget();
    const repo = sampleRepo();
    const git = new ScriptedGit();
    const diffText = 'diff --git a/a.txt\n-one\n+two\n';
    git.push('diff', { code: 0, stdout: diffText });
    const dir = workspacePath(root, target);
    const workspace = await providerFor(root, git).open({
      target,
      repo,
      signal: new AbortController().signal,
    });

    assert.equal(await workspace.diff(), diffText);
    const callsAfterDiff = git.calls.length;
    assert.deepEqual(git.calls.at(-1)?.args, [
      '-C',
      dir,
      'diff',
      '--no-color',
      '--no-ext-diff',
      repo.diffRefs.baseSha,
      repo.diffRefs.headSha,
    ]);
    assert.equal(await workspace.diff(), diffText);
    assert.equal(git.calls.length, callsAfterDiff);

    await workspace.dispose();
    assert.equal(await exists(dir), false);
    await workspace.dispose();
  });
});

void test('mirror mode fetches into a bare cache and links alternates', async () => {
  await withRoot(async (root) => {
    const cache = await mkdtemp(path.join(tmpdir(), 'mira-mirror-'));
    try {
      const target = sampleTarget();
      const repo = sampleRepo();
      const git = new ScriptedGit();
      const dir = workspacePath(root, target);
      const mirror = path.join(cache, `${mirrorKey(repo.httpUrl)}.git`);
      const head = repo.diffRefs.headSha;
      const base = repo.diffRefs.baseSha;
      const workspace = await providerFor(root, git, {
        mode: 'mirror',
        mirrorCacheDir: cache,
      }).open({ target, repo, signal: new AbortController().signal });

      assert.deepEqual(
        git.calls.map((call) => call.args),
        [
          ['init', '--bare', '--quiet', mirror],
          [`--git-dir=${mirror}`, 'remote', 'add', 'origin', repo.httpUrl],
          [
            `--git-dir=${mirror}`,
            'fetch',
            '--quiet',
            '--no-tags',
            '--no-write-fetch-head',
            '--filter=blob:none',
            'origin',
            base,
            head,
          ],
          ['init', '--quiet', dir],
          ['-C', dir, 'remote', 'add', 'origin', repo.httpUrl],
          ['-C', dir, 'config', 'remote.origin.promisor', 'true'],
          ['-C', dir, 'config', 'remote.origin.partialclonefilter', 'blob:none'],
          ['-C', dir, 'cat-file', '-e', `${head}^{commit}`],
          ['-C', dir, 'cat-file', '-e', `${base}^{commit}`],
          ['-C', dir, '-c', 'advice.detachedHead=false', 'checkout', '--quiet', '--detach', head],
        ],
      );
      const alternates = await readFile(
        path.join(dir, '.git', 'objects', 'info', 'alternates'),
        'utf8',
      );
      assert.equal(alternates, `${path.join(mirror, 'objects')}\n`);
      await workspace.dispose();
    } finally {
      await rm(cache, { recursive: true, force: true });
    }
  });
});

void test('an existing mirror is fetched without reinitializing the bare cache', async () => {
  await withRoot(async (root) => {
    const cache = await mkdtemp(path.join(tmpdir(), 'mira-mirror-'));
    try {
      const repo = sampleRepo();
      const mirror = path.join(cache, `${mirrorKey(repo.httpUrl)}.git`);
      await mkdir(mirror, { recursive: true });
      const git = new ScriptedGit();
      const workspace = await providerFor(root, git, {
        mode: 'mirror',
        mirrorCacheDir: cache,
      }).open({
        target: sampleTarget(),
        repo,
        signal: new AbortController().signal,
      });

      assert.equal(
        git.calls.some((call) => call.args[0] === 'init' && call.args.includes('--bare')),
        false,
      );
      assert.equal(
        git.calls.some(
          (call) => call.args[0]?.startsWith('--git-dir=') === true && call.args.includes('remote'),
        ),
        false,
      );
      const worktreeRemote = git.calls.find(
        (call) => call.args.includes('remote') && call.args.includes('add'),
      );
      assert.ok(worktreeRemote);
      assert.equal(worktreeRemote.args[0], '-C');
      await workspace.dispose();
    } finally {
      await rm(cache, { recursive: true, force: true });
    }
  });
});

void test('sweep removes only stale mira-work directories', async () => {
  await withRoot(async (root) => {
    const ttlMs = 6 * 60 * 60 * 1000;
    const stale = path.join(root, 'mira-work-old');
    const fresh = path.join(root, 'mira-work-new');
    const other = path.join(root, 'other-dir');
    await mkdir(stale);
    await mkdir(fresh);
    await mkdir(other);
    const staleTime = new Date(NOW.getTime() - ttlMs - 60_000);
    await utimes(stale, staleTime, staleTime);
    await utimes(fresh, NOW, NOW);
    await utimes(other, staleTime, staleTime);

    const git = new ScriptedGit();
    const removed = await providerFor(root, git).sweep();

    assert.equal(removed, 1);
    assert.equal(await exists(stale), false);
    assert.equal(await exists(fresh), true);
    assert.equal(await exists(other), true);
    assert.equal(git.calls.length, 0);
  });
});
