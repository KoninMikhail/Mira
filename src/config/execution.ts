/**
 * Worker route and sweeper timings. Core always dispatches; `MIRA_EXECUTION`
 * other than unset/`worker` and any project list fail at startup.
 */
import { ROUTE_NAME_PATTERN } from '../contracts/worker/index.ts';
import { isPresent } from '../shared/lib/guards/index.ts';

export interface ExecutionSettings {
  defaultRoute: string;
  defaultModel?: string;
  sweepMs: number;
  graceMs: number;
}

const SWEEP_MS = { name: 'MIRA_WORKER_SWEEP_MS', fallback: 5000, min: 1000, max: 600_000 };
const GRACE_MS = { name: 'MIRA_WORKER_GRACE_MS', fallback: 30_000, min: 0, max: 3_600_000 };

function rejectRetiredExecution(env: NodeJS.ProcessEnv): void {
  const raw = env['MIRA_EXECUTION'];
  if (!isPresent(raw))
    return;
  const trimmed = raw.trim();
  const mode = trimmed.toLowerCase();
  if (mode === '' || mode === 'worker')
    return;
  throw new Error(
    `MIRA_EXECUTION=${trimmed} is no longer supported: core always dispatches to the worker; unset MIRA_EXECUTION`,
  );
}

function rejectProjectList(env: NodeJS.ProcessEnv): void {
  const raw = env['MIRA_EXECUTION_PROJECTS'];
  if (!isPresent(raw))
    return;
  const listed = raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  if (listed.length === 0)
    return;
  throw new Error(
    'MIRA_EXECUTION_PROJECTS is no longer supported: every project uses the worker; unset it',
  );
}

function readDefaultRoute(env: NodeJS.ProcessEnv): string {
  const raw = env['MIRA_WORKER_DEFAULT_ROUTE'];
  if (!isPresent(raw))
    return 'default';
  const route = raw.trim();
  if (ROUTE_NAME_PATTERN.test(route))
    return route;
  throw new Error(
    `MIRA_WORKER_DEFAULT_ROUTE must match ${ROUTE_NAME_PATTERN.source} (got "${raw}")`,
  );
}

function readDefaultModel(env: NodeJS.ProcessEnv): string | undefined {
  const raw = env['MIRA_WORKER_DEFAULT_MODEL'];
  if (!isPresent(raw))
    return undefined;
  const model = raw.trim();
  if (model.length === 0)
    return undefined;
  return model;
}

function readBoundedInteger(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = env[name];
  if (!isPresent(raw))
    return fallback;
  const parsed = Number.parseInt(raw, 10);
  const exact = String(parsed) === raw.trim();
  const inRange = parsed >= min && parsed <= max;
  if (exact && inRange)
    return parsed;
  throw new Error(`${name} must be an integer in ${min}..${max} (got "${raw}")`);
}

export function readExecutionSettings(env: NodeJS.ProcessEnv = process.env): ExecutionSettings {
  rejectRetiredExecution(env);
  rejectProjectList(env);
  const settings: ExecutionSettings = {
    defaultRoute: readDefaultRoute(env),
    sweepMs: readBoundedInteger(env, SWEEP_MS.name, SWEEP_MS.fallback, SWEEP_MS.min, SWEEP_MS.max),
    graceMs: readBoundedInteger(env, GRACE_MS.name, GRACE_MS.fallback, GRACE_MS.min, GRACE_MS.max),
  };
  const defaultModel = readDefaultModel(env);
  if (isPresent(defaultModel))
    settings.defaultModel = defaultModel;
  return settings;
}
