import { isRecord } from '../../../shared/lib/guards/index.ts';
import type { CliParams } from './cli-params.ts';

const PARAM_KEYS: readonly string[] = ['command', 'keyEnv', 'env', 'cwd'];
const ENV_NAME = /^[A-Z_][A-Z0-9_]*$/;
const WORKER_ENV: readonly string[] = ['PATH', 'HOME'];

function parseCommand(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length === 0)
    return undefined;
  const items: readonly unknown[] = value;
  const command: string[] = [];
  for (const item of items) {
    if (typeof item !== 'string' || item === '')
      return undefined;
    command.push(item);
  }
  return command;
}

function parseEnv(value: unknown): Record<string, string> | undefined {
  if (value === undefined)
    return {};
  if (!isRecord(value))
    return undefined;
  const env: Record<string, string> = {};
  for (const [name, text] of Object.entries(value)) {
    if (!ENV_NAME.test(name) || typeof text !== 'string')
      return undefined;
    env[name] = text;
  }
  return env;
}

/** Parsed params, or the problem as text. */
export function parseCliParams(params: Readonly<Record<string, unknown>>): CliParams | string {
  const extra = Object.keys(params).find((key) => !PARAM_KEYS.includes(key));
  if (extra !== undefined)
    return `unknown key "${extra}"`;
  const command = parseCommand(params['command']);
  if (!command)
    return 'command must be a non-empty list of strings';
  const keyEnv = params['keyEnv'];
  const badKeyEnv = keyEnv !== undefined && (typeof keyEnv !== 'string' || !ENV_NAME.test(keyEnv));
  if (badKeyEnv)
    return 'keyEnv must be an environment variable name';
  const env = parseEnv(params['env']);
  if (!env)
    return 'env must map variable names to strings';
  const reserved = WORKER_ENV.find((name) => Object.hasOwn(env, name));
  if (reserved !== undefined)
    return `env.${reserved} is set by the worker`;
  if (typeof keyEnv === 'string' && Object.hasOwn(env, keyEnv))
    return `env.${keyEnv} clashes with keyEnv`;
  const cwd = params['cwd'] ?? 'workspace';
  if (cwd !== 'workspace' && cwd !== 'scratch')
    return 'cwd must be workspace or scratch';
  const parsed: CliParams = { command, env, cwd };
  if (typeof keyEnv === 'string')
    parsed.keyEnv = keyEnv;
  return parsed;
}
