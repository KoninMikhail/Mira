/**
 * Generic command-line agent runner. Pack params give the argv;
 * the prompt goes to stdin, the answer comes from stdout. Each run gets a
 * fresh HOME and scratch directory that are removed afterwards.
 */
import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';

import {
  LlmError,
  type LlmOutcome,
  type LlmRunner,
  type LlmTask,
} from '../../../worker/ports/llm.ts';
import { redactSecrets } from '../redact.ts';
import { CLI_KILL_GRACE_MS } from './cli-kill-grace-ms.ts';
import { CLI_OUTPUT_MAX } from './cli-output-max.ts';
import type { CliParams } from './cli-params.ts';
import type { CliRunnerOptions } from './cli-runner-options.ts';
import { CLI_STDERR_TAIL } from './cli-stderr-tail.ts';
import { parseCliParams } from './parse-cli-params.ts';

const CAPABILITIES = { workspace: true, jsonSchema: false, tools: false } as const;

interface RunDirs {
  dir: string;
  home: string;
  work: string;
}

type StopReason = 'deadline' | 'abort' | 'overflow';

interface ChildExit {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  reason?: StopReason;
}

interface SpawnInput {
  file: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  input: string;
  task: LlmTask;
}

function validateParams(params: Readonly<Record<string, unknown>>): string | undefined {
  const parsed = parseCliParams(params);
  return typeof parsed === 'string'
    ? parsed
    : undefined;
}

async function prepareRun(root: string, homeDir: string | undefined): Promise<RunDirs> {
  await mkdir(root, { recursive: true });
  const dir = await mkdtemp(path.join(root, 'run-'));
  const home = path.join(dir, 'home');
  const work = path.join(dir, 'work');
  if (homeDir === undefined)
    await mkdir(home);
  else
    await cp(homeDir, home, { recursive: true });
  await mkdir(work);
  return { dir, home, work };
}

function hostValue(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const direct = env[name];
  if (direct !== undefined)
    return direct;
  const key = Object.keys(env).find((item) => item.toUpperCase() === name);
  if (key === undefined)
    return undefined;
  return env[key];
}

function childEnv(
  options: CliRunnerOptions,
  params: CliParams,
  home: string,
  key: string,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: hostValue(options.hostEnv, 'PATH') ?? '',
    HOME: home,
    LANG: 'C.UTF-8',
  };
  const systemRoot = hostValue(options.hostEnv, 'SYSTEMROOT');
  if (process.platform === 'win32' && systemRoot !== undefined)
    env['SYSTEMROOT'] = systemRoot;
  Object.assign(env, params.env);
  if (params.keyEnv !== undefined)
    env[params.keyEnv] = key;
  return env;
}

function promptText(task: LlmTask): string {
  return task.messages.map((message) => message.content).join('\n\n');
}

function spawnCli(input: SpawnInput): Promise<ChildExit> {
  return new Promise((resolve, reject) => {
    const { task } = input;
    const child = spawn(input.file, input.args, {
      cwd: input.cwd,
      env: input.env,
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const stdout: Buffer[] = [];
    let stdoutBytes = 0;
    let stderr = '';
    let reason: StopReason | undefined;
    let killTimer: NodeJS.Timeout | undefined;
    const stop = (why: StopReason): void => {
      if (reason)
        return;
      reason = why;
      child.kill('SIGTERM');
      killTimer = setTimeout(() => child.kill('SIGKILL'), CLI_KILL_GRACE_MS);
    };
    const onAbort = (): void => stop('abort');
    const deadlineTimer = setTimeout(
      () => stop('deadline'),
      Math.max(0, task.deadlineAt.getTime() - Date.now()),
    );
    const cleanup = (): void => {
      clearTimeout(deadlineTimer);
      if (killTimer)
        clearTimeout(killTimer);
      task.signal.removeEventListener('abort', onAbort);
    };
    task.signal.addEventListener('abort', onAbort, { once: true });
    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBytes += chunk.length;
      if (stdoutBytes > CLI_OUTPUT_MAX) {
        stop('overflow');
        return;
      }
      stdout.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-CLI_STDERR_TAIL);
    });
    child.stdin.on('error', () => {
      // A CLI may exit before it reads stdin; the exit code tells what happened.
    });
    child.on('error', (error) => {
      cleanup();
      reject(error);
    });
    child.on('close', (code, signal) => {
      cleanup();
      const exit: ChildExit = {
        code,
        signal,
        stdout: Buffer.concat(stdout).toString('utf8'),
        stderr,
      };
      if (reason)
        exit.reason = reason;
      resolve(exit);
    });
    child.stdin.end(input.input);
  });
}

function spawnError(error: unknown, file: string): LlmError {
  const missing =
    typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
  if (missing)
    return new LlmError('internal', `CLI command not found: ${file}`);
  const message = error instanceof Error
    ? error.message
    : String(error);
  return new LlmError('internal', `CLI failed to start: ${message}`);
}

function outcomeOf(exit: ChildExit, key: string): LlmOutcome {
  if (exit.reason === 'deadline')
    throw new LlmError('timeout', 'CLI run passed the deadline');
  if (exit.reason === 'abort')
    throw new LlmError('aborted', 'CLI run aborted');
  if (exit.reason === 'overflow')
    throw new LlmError('output', 'CLI output exceeds 4 MiB');
  if (exit.code === 0)
    return { text: exit.stdout };
  const how = exit.code === null
    ? `signal ${String(exit.signal)}`
    : `code ${String(exit.code)}`;
  const tail = redactSecrets(exit.stderr, key === ''
    ? []
    : [key]);
  throw new LlmError('internal', `CLI exited with ${how}: ${tail}`);
}

async function runTask(options: CliRunnerOptions, task: LlmTask): Promise<LlmOutcome> {
  if (task.signal.aborted)
    throw new LlmError('aborted', 'request aborted before start');
  const params = parseCliParams(task.params ?? {});
  if (typeof params === 'string')
    throw new LlmError('internal', `cli params: ${params}`);
  const [file, ...args] = params.command.map((item) => item.replaceAll('{{model}}', task.model));
  if (file === undefined)
    throw new LlmError('internal', 'cli params: command must be a non-empty list of strings');
  const key = params.keyEnv === undefined
    ? ''
    : options.apiKey.read();
  const run = await prepareRun(options.scratchRoot, task.homeDir);
  try {
    const useScratch = params.cwd === 'scratch' || task.workspaceDir === undefined;
    const cwd = useScratch
      ? run.work
      : (task.workspaceDir ?? run.work);
    const env = childEnv(options, params, run.home, key);
    let exit: ChildExit;
    try {
      exit = await spawnCli({ file, args, cwd, env, input: promptText(task), task });
    } catch (error) {
      throw spawnError(error, file);
    }
    return outcomeOf(exit, key);
  } finally {
    await rm(run.dir, { recursive: true, force: true });
  }
}

export function createCliRunner(options: CliRunnerOptions): LlmRunner {
  return {
    name: 'cli',
    version: '1',
    capabilities: CAPABILITIES,
    validateParams,
    run: (task) => runTask(options, task),
  };
}
