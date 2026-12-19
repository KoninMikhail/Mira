import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';

import { ASSIGN } from './env-assign.ts';
import type { EnvMap } from './parse-env-file.ts';

const UNQUOTED_SAFE = /^[A-Za-z0-9_./:+@=-]+$/;

/**
 * Replace or append assignments for `updates` while preserving comments and
 * unrelated keys. Creates the file when it does not exist.
 */
export async function upsertEnvFile(filePath: string, updates: EnvMap): Promise<void> {
  const keys = Object.keys(updates);

  if (keys.length === 0)
    return;

  let text = '';
  const envFileExists = existsSync(filePath);

  if (envFileExists)
    text = await readFile(filePath, 'utf8');

  const newline = text.includes('\r\n')
    ? '\r\n'
    : '\n';
  const lines = text === ''
    ? []
    : text.split(/\r?\n/);

  // Drop a trailing empty entry that split() adds when the file ends with a newline.
  if (lines.length > 0 && lines.at(-1) === '')
    lines.pop();

  const seen = new Set<string>();
  const next = lines.map((line) => {
    const match = ASSIGN.exec(line);
    const key = match?.[1];
    const keepsLine = key === undefined || !Object.hasOwn(updates, key);

    if (keepsLine)
      return line;

    seen.add(key);
    return `${key}=${quoteValue(updates[key] ?? '')}`;
  });

  for (const key of keys) if (!seen.has(key))
    next.push(`${key}=${quoteValue(updates[key] ?? '')}`);

  const body = next.join(newline) + newline;
  await writeFile(filePath, body, 'utf8');
}

function quoteValue(value: string): string {
  if (value === '' || !UNQUOTED_SAFE.test(value))
    return `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\n', '\\n')}"`;

  return value;
}
