import { ASSIGN } from './env-assign.ts';

export type EnvMap = Record<string, string>;

/** Parse KEY=VALUE lines. Comments and blank lines are ignored. */
export function parseEnvFile(text: string): EnvMap {
  const out: EnvMap = {};
  const body = text.charCodeAt(0) === 0xfeff
    ? text.slice(1)
    : text;
  for (const raw of body.split(/\r?\n/)) {
    const trimmed = raw.trim();

    if (trimmed === '' || trimmed.startsWith('#'))
      continue;

    const match = ASSIGN.exec(raw);
    const key = match?.[1];
    const rawValue = match?.[2];

    if (key === undefined || rawValue === undefined)
      continue;

    out[key] = unquoteValue(rawValue);
  }
  return out;
}

function unquoteValue(raw: string): string {
  let value = raw.trim();
  const hash = unquotedHashIndex(value);

  if (hash !== -1)
    value = value.slice(0, hash).trimEnd();

  if (value.length >= 2) {
    const start = value[0];
    const end = value.at(-1);

    if (start === '"' && end === '"')
      return value
        .slice(1, -1)
        .replaceAll('\\n', '\n')
        .replaceAll('\\r', '\r')
        .replaceAll('\\"', '"')
        .replaceAll('\\\\', '\\');

    if (start === "'" && end === "'")
      return value.slice(1, -1);
  }

  return value;
}

function unquotedHashIndex(value: string): number {
  if (value.startsWith('"') || value.startsWith("'"))
    return -1;

  const idx = value.indexOf(' #');
  return idx === -1
    ? -1
    : idx;
}
