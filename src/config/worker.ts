/** Worker process settings: queue, engine, git checkout, and harness directory. */
import { hostname, tmpdir } from 'node:os';
import path from 'node:path';

import { ROUTE_NAME_PATTERN } from '../contracts/worker/index.ts';
import { isPresent } from '../shared/lib/guards/index.ts';

export class WorkerConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkerConfigError';
  }
}

export type WorkerEngine = 'openai' | 'anthropic' | 'cursor' | 'opencode' | 'cli';

type CheckoutMode = 'fresh' | 'mirror';

export interface WorkerConfig {
  rabbitUrl: string;
  prefix: string;
  route: string;
  workerId: string;
  concurrency: number;
  workspaceRoot: string;
  checkout: CheckoutMode;
  mirrorCacheDir?: string;
  gitUsername: string;
  gitTokenEnv: 'WORKER_GIT_TOKEN';
  engine: WorkerEngine;
  llmBaseUrl?: string;
  llmKeyEnv: 'WORKER_LLM_API_KEY';
  opencodeProvider?: string;
  allowedModels: string[];
  harnessDir: string;
  healthPort?: number;
}

export const FORBIDDEN_WORKER_ENV: readonly string[] = [
  'DATABASE_URL',
  'POSTGRES_URL',
  'GITLAB_TOKEN',
  'LLM_API_KEY',
];

const ENGINES: readonly WorkerEngine[] = ['openai', 'anthropic', 'cursor', 'opencode', 'cli'];
const CHECKOUT_MODES: readonly CheckoutMode[] = ['fresh', 'mirror'];
const PREFIX_PATTERN = /^[a-z][a-z0-9_.-]*$/;
const MIN_CONCURRENCY = 1;
const MAX_CONCURRENCY = 16;
const MIN_PORT = 1;
const MAX_PORT = 65_535;

function isListed<T extends string>(value: string, allowed: readonly T[]): value is T {
  return (allowed as readonly string[]).includes(value);
}

function trimmed(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const value = env[name];
  if (!isPresent(value))
    return undefined;
  const text = value.trim();
  if (text.length === 0)
    return undefined;
  return text;
}

function requireText(env: NodeJS.ProcessEnv, name: string): string {
  const value = trimmed(env, name);
  if (!isPresent(value))
    throw new WorkerConfigError(`${name} is required`);
  return value;
}

function requireSecret(env: NodeJS.ProcessEnv, name: string): void {
  const direct = isPresent(env[name]);
  const fromFile = isPresent(env[`${name}_FILE`]);
  if (direct || fromFile)
    return;
  throw new WorkerConfigError(`${name} or ${name}_FILE is required`);
}

function parseInteger(raw: string): number | undefined {
  if (!/^[1-9]\d*$|^0$/.test(raw))
    return undefined;
  const value = Number(raw);
  if (!Number.isInteger(value))
    return undefined;
  return value;
}

function forbidForeignEnv(env: NodeJS.ProcessEnv): void {
  for (const name of FORBIDDEN_WORKER_ENV) {
    const value = env[name];
    if (!isPresent(value) || value.length === 0)
      continue;
    throw new WorkerConfigError(`worker must not receive ${name}`);
  }
}

function forbidRemovedEnv(env: NodeJS.ProcessEnv): void {
  if (isPresent(trimmed(env, 'WORKER_PROMPTS_DIR')))
    throw new WorkerConfigError(
      'WORKER_PROMPTS_DIR was removed; mount a harness and set MIRA_HARNESS_DIR (docs/03-reference/harness.md)',
    );
  if (isPresent(trimmed(env, 'MIRA_PROFILES_DIR')))
    throw new WorkerConfigError(
      'MIRA_PROFILES_DIR was removed from the worker; put stack advice into a harness pack prompt (docs/03-reference/harness.md)',
    );
  if (isPresent(trimmed(env, 'WORKER_PROVIDER')))
    throw new WorkerConfigError('WORKER_PROVIDER was renamed to WORKER_ENGINE');
  if (isPresent(trimmed(env, 'WORKER_OPENAI_PROFILE')))
    throw new WorkerConfigError(
      'WORKER_OPENAI_PROFILE was removed; set request params in a harness pack (docs/03-reference/harness.md)',
    );
  const removedMcpConfig = trimmed(env, 'MIRA_MCP_CONFIG');
  if (isPresent(removedMcpConfig))
    throw new WorkerConfigError(
      'MIRA_MCP_CONFIG was removed; declare MCP servers in a harness pack (docs/03-reference/harness.md)',
    );
}

function isIntegerInRange(value: number | undefined, min: number, max: number): value is number {
  return isPresent(value) && value >= min && value <= max;
}

function readBoundedInteger(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = trimmed(env, name);
  if (!isPresent(raw))
    return fallback;
  const value = parseInteger(raw);
  if (!isIntegerInRange(value, min, max))
    throw new WorkerConfigError(`${name} must be an integer from ${min} to ${max}`);
  return value;
}

function readHealthPort(env: NodeJS.ProcessEnv): number | undefined {
  const raw = trimmed(env, 'WORKER_HEALTH_PORT');
  if (!isPresent(raw))
    return undefined;
  const port = parseInteger(raw);
  if (!isIntegerInRange(port, MIN_PORT, MAX_PORT))
    throw new WorkerConfigError(
      `WORKER_HEALTH_PORT must be an integer from ${MIN_PORT} to ${MAX_PORT}`,
    );
  return port;
}

function readEngine(env: NodeJS.ProcessEnv): WorkerEngine {
  const value = requireText(env, 'WORKER_ENGINE');
  if (isListed(value, ENGINES))
    return value;
  throw new WorkerConfigError(
    'WORKER_ENGINE must be one of openai, anthropic, cursor, opencode, cli',
  );
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function readLlmBaseUrl(env: NodeJS.ProcessEnv, engine: WorkerEngine): string | undefined {
  const value = trimmed(env, 'WORKER_LLM_BASE_URL');
  if (!isPresent(value)) {
    if (engine === 'openai')
      throw new WorkerConfigError('WORKER_LLM_BASE_URL is required for engine openai');
    return undefined;
  }
  if (!isHttpUrl(value))
    throw new WorkerConfigError('WORKER_LLM_BASE_URL must be an http(s) URL');
  return value;
}

function readOpencodeProvider(env: NodeJS.ProcessEnv, engine: WorkerEngine): string | undefined {
  const value = trimmed(env, 'WORKER_OPENCODE_PROVIDER');
  if (engine === 'opencode' && !isPresent(value))
    throw new WorkerConfigError('WORKER_OPENCODE_PROVIDER is required for engine opencode');
  return value;
}

function readCheckout(env: NodeJS.ProcessEnv): CheckoutMode {
  const value = trimmed(env, 'MIRA_CHECKOUT') ?? 'fresh';
  if (isListed(value, CHECKOUT_MODES))
    return value;
  throw new WorkerConfigError('MIRA_CHECKOUT must be fresh or mirror');
}

function readMirrorCacheDir(env: NodeJS.ProcessEnv, checkout: CheckoutMode): string | undefined {
  const value = trimmed(env, 'MIRA_CHECKOUT_CACHE_DIR');
  if (checkout === 'mirror' && !isPresent(value))
    throw new WorkerConfigError('MIRA_CHECKOUT_CACHE_DIR is required when MIRA_CHECKOUT=mirror');
  return value;
}

function readModels(env: NodeJS.ProcessEnv): string[] {
  const raw = env['WORKER_MODELS'];
  if (!isPresent(raw))
    return [];
  const models: string[] = [];
  for (const item of raw.split(',')) {
    const name = item.trim();
    if (name.length === 0)
      continue;
    models.push(name);
  }
  return models;
}

export function loadWorkerConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  forbidForeignEnv(env);
  forbidRemovedEnv(env);
  const rabbitUrl = requireText(env, 'RABBIT_URL');
  const route = requireText(env, 'WORKER_ROUTE');
  if (!ROUTE_NAME_PATTERN.test(route))
    throw new WorkerConfigError(`WORKER_ROUTE must match ${ROUTE_NAME_PATTERN.source}`);

  const prefix = trimmed(env, 'MIRA_QUEUE_PREFIX') ?? 'mira';
  if (!PREFIX_PATTERN.test(prefix))
    throw new WorkerConfigError(`MIRA_QUEUE_PREFIX must match ${PREFIX_PATTERN.source}`);

  const concurrency = readBoundedInteger(
    env,
    'WORKER_CONCURRENCY',
    1,
    MIN_CONCURRENCY,
    MAX_CONCURRENCY,
  );
  const workerId = trimmed(env, 'WORKER_ID') ?? `${hostname()}-${process.pid}`;
  const healthPort = readHealthPort(env);
  const engine = readEngine(env);
  if (engine !== 'cli')
    requireSecret(env, 'WORKER_LLM_API_KEY');
  requireSecret(env, 'WORKER_GIT_TOKEN');
  const llmBaseUrl = readLlmBaseUrl(env, engine);
  const opencodeProvider = readOpencodeProvider(env, engine);
  const checkout = readCheckout(env);
  const mirrorCacheDir = readMirrorCacheDir(env, checkout);
  const gitUsername = trimmed(env, 'WORKER_GIT_USERNAME') ?? 'oauth2';
  const workspaceRoot = trimmed(env, 'WORKSPACE_ROOT') ?? path.join(tmpdir(), 'mira-worker');
  const harnessDir = path.resolve(trimmed(env, 'MIRA_HARNESS_DIR') ?? 'harness');
  const config: WorkerConfig = {
    rabbitUrl,
    prefix,
    route,
    workerId,
    concurrency,
    workspaceRoot,
    checkout,
    gitUsername,
    gitTokenEnv: 'WORKER_GIT_TOKEN',
    engine,
    llmKeyEnv: 'WORKER_LLM_API_KEY',
    allowedModels: readModels(env),
    harnessDir,
  };
  if (isPresent(healthPort))
    config.healthPort = healthPort;
  if (isPresent(mirrorCacheDir))
    config.mirrorCacheDir = mirrorCacheDir;
  if (isPresent(llmBaseUrl))
    config.llmBaseUrl = llmBaseUrl;
  if (isPresent(opencodeProvider))
    config.opencodeProvider = opencodeProvider;
  return config;
}
