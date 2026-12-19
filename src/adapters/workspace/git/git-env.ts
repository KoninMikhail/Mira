/**
 * Child environment for git. Credentials travel only in `GIT_CONFIG_VALUE_0`;
 * the rest of the process environment is dropped except {@link GIT_ENV_ALLOWLIST}.
 */
import { isPresent } from '../../../shared/lib/guards/index.ts';

export const GIT_ENV_ALLOWLIST: readonly string[] = [
  'PATH',
  'HOME',
  'LANG',
  'LC_ALL',
  'TMPDIR',
  'TEMP',
  'TMP',
  'SYSTEMROOT',
  'USERPROFILE',
  'HTTPS_PROXY',
  'HTTP_PROXY',
  'NO_PROXY',
];

export function gitEnv(
  base: NodeJS.ProcessEnv,
  credential: { username: string; token: string } | undefined,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    GIT_TERMINAL_PROMPT: '0',
    GIT_CONFIG_NOSYSTEM: '1',
  };

  for (const key of GIT_ENV_ALLOWLIST) {
    const value = base[key];
    if (isPresent(value))
      env[key] = value;
  }

  if (!isPresent(credential))
    return env;

  const basic = Buffer.from(`${credential.username}:${credential.token}`).toString('base64');
  env['GIT_CONFIG_COUNT'] = '1';
  env['GIT_CONFIG_KEY_0'] = 'http.extraHeader';
  env['GIT_CONFIG_VALUE_0'] = `Authorization: Basic ${basic}`;
  return env;
}
