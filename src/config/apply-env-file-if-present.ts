import { existsSync, readFileSync } from 'node:fs';

import { parseEnvFile } from './parse-env-file.ts';

/**
 * Fill missing keys in `env` from a `.env` file. Does nothing if the file is
 * absent. Returns whether the file was read.
 */
export function applyEnvFileIfPresent(
  filePath: string,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (filePath.trim() === '' || !existsSync(filePath))
    return false;

  const parsed = parseEnvFile(readFileSync(filePath, 'utf8'));
  for (const [key, value] of Object.entries(parsed)) {
    const current = env[key];

    if (!current)
      env[key] = value;
  }
  return true;
}
