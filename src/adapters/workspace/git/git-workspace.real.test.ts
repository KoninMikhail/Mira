import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import type { RepoRef, TargetRef } from '../../../contracts/worker/context.ts';
import { isPresent } from '../../../shared/lib/guards/index.ts';
import type { RepoWorkspace } from '../../../worker/ports/workspace.ts';
import { GitWorkspaceProvider } from './git-workspace.ts';

const exec = promisify(execFile);

function hostEnv(): NodeJS.ProcessEnv {
  return globalThis.process['env'];
}

function gitAvailable(): boolean {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore', windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

const hasGit = gitAvailable();

async function runGit(cwd: string | undefined, args: readonly string[]): Promise<string> {
  try {
    const { stdout } = await exec('git', [...args], {
      windowsHide: true,
      ...(isPresent(cwd)
        ? { cwd }
        : {}),
    });
    return stdout.toString().trim();
  } catch (error) {
    const stderr =
      error instanceof Error && 'stderr' in error
        ? String(error.stderr)
        : String(error);
    throw new Error(`git ${args.join(' ')} failed: ${stderr.trim()}`);
  }
}

interface LocalRepo {
  root: string;
  origin: string;
  httpUrl: string;
  base: string;
  head: string;
}

async function createLocalRepo(): Promise<LocalRepo> {
  const root = await mkdtemp(path.join(tmpdir(), 'mira-real-git-'));
  const origin = path.join(root, 'origin.git');
  const seed = path.join(root, 'seed');
  await runGit(undefined, ['init', '--bare', origin]);
  await runGit(origin, ['config', 'uploadpack.allowFilter', 'true']);
  await runGit(undefined, ['init', '-b', 'main', seed]);
  await runGit(seed, ['config', 'core.autocrlf', 'false']);
  await writeFile(path.join(seed, 'a.txt'), 'one');
  await runGit(seed, ['add', 'a.txt']);
  await runGit(seed, [
    '-c',
    'user.email=dev@example.com',
    '-c',
    'user.name=Dev',
    'commit',
    '-m',
    'base',
  ]);
  const base = await runGit(seed, ['rev-parse', 'HEAD']);
  await runGit(seed, ['checkout', '-b', 'feature']);
  await writeFile(path.join(seed, 'a.txt'), 'two');
  await runGit(seed, ['add', 'a.txt']);
  await runGit(seed, [
    '-c',
    'user.email=dev@example.com',
    '-c',
    'user.name=Dev',
    'commit',
    '-m',
    'head',
  ]);
  const head = await runGit(seed, ['rev-parse', 'HEAD']);
  await runGit(seed, ['remote', 'add', 'origin', origin]);
  await runGit(seed, ['push', 'origin', 'main', 'feature']);
  return { root, origin, httpUrl: pathToFileURL(origin).href, base, head };
}

function targetFor(head: string): TargetRef {
  return { projectId: 'group/app', projectPath: 'group/app', mrIid: 42, headSha: head };
}

function repoFor(local: LocalRepo): RepoRef {
  return {
    httpUrl: local.httpUrl,
    diffRefs: { baseSha: local.base, startSha: local.base, headSha: local.head },
    sourceBranch: 'feature',
    targetBranch: 'main',
  };
}

async function assertCheckout(workspace: RepoWorkspace, head: string): Promise<void> {
  assert.equal(await readFile(path.join(workspace.dir, 'a.txt'), 'utf8'), 'two');
  const config = await readFile(path.join(workspace.dir, '.git', 'config'), 'utf8');
  assert.equal(config.includes('unused'), false);
  const diff = await workspace.diff();
  assert.equal(diff.includes('-one'), true);
  assert.equal(diff.includes('+two'), true);
  assert.equal(await runGit(workspace.dir, ['rev-parse', 'HEAD']), head);
}

void test('fresh checkout against a local bare repository', { skip: !hasGit }, async () => {
  const local = await createLocalRepo();
  const root = path.join(local.root, 'work');
  await mkdir(root);
  try {
    const provider = new GitWorkspaceProvider({
      root,
      mode: 'fresh',
      credential: { username: 'x', token: { read: () => 'unused' } },
      env: hostEnv(),
    });
    const workspace = await provider.open({
      target: targetFor(local.head),
      repo: repoFor(local),
      signal: new AbortController().signal,
    });
    await assertCheckout(workspace, local.head);
    await workspace.dispose();
    await assert.rejects(() => readFile(path.join(workspace.dir, 'a.txt'), 'utf8'));
  } finally {
    await rm(local.root, { recursive: true, force: true });
  }
});

void test('mirror checkout against a local bare repository', { skip: !hasGit }, async () => {
  const local = await createLocalRepo();
  const root = path.join(local.root, 'work');
  const cache = path.join(local.root, 'cache');
  await mkdir(root);
  await mkdir(cache);
  try {
    const provider = new GitWorkspaceProvider({
      root,
      mode: 'mirror',
      mirrorCacheDir: cache,
      credential: { username: 'x', token: { read: () => 'unused' } },
      env: hostEnv(),
    });
    const workspace = await provider.open({
      target: targetFor(local.head),
      repo: repoFor(local),
      signal: new AbortController().signal,
    });
    await assertCheckout(workspace, local.head);
    await workspace.dispose();
    await assert.rejects(() => readFile(path.join(workspace.dir, 'a.txt'), 'utf8'));
  } finally {
    await rm(local.root, { recursive: true, force: true });
  }
});
