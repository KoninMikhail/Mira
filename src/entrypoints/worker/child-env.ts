/**
 * Removes worker, queue, and ambient SDK credentials from a process environment
 * before a child process inherits it.
 */

export const CHILD_ENV_DENY_PREFIXES: readonly string[] = ['WORKER_', 'MIRA_', 'RABBIT_'];

export const CHILD_ENV_DENY_NAMES: readonly string[] = [
  'CURSOR_API_KEY',
  'CURSOR_API_KEY_FILE',
  'CURSOR_SERVICE_ACCOUNT_KEY',
  'GROK_BUILD_API_KEY',
];

function isDenied(name: string): boolean {
  const deniedByName = CHILD_ENV_DENY_NAMES.includes(name);
  const deniedByPrefix = CHILD_ENV_DENY_PREFIXES.some((prefix) => name.startsWith(prefix));
  return deniedByName || deniedByPrefix;
}

export function scrubProcessEnv(env: NodeJS.ProcessEnv): string[] {
  const removed: string[] = [];
  for (const name of Object.keys(env)) {
    if (!isDenied(name))
      continue;
    delete env[name];
    removed.push(name);
  }
  removed.sort();
  return removed;
}
