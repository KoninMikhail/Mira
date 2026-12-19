/**
 * Repository rules tail (AGENTS.md and `.cursor/rules`) read from a checkout.
 * Port of the legacy engine `rulesTail`: same order, containment, and budget.
 */
import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

import { isPresent } from '../../../shared/lib/guards/index.ts';

/** `.env`, `.env.local`, and any other `.env*` name. */
function isEnvFileName(name: string): boolean {
  return name.toLowerCase().startsWith('.env');
}

export async function readRepoRules(dir: string, maxBytes: number): Promise<string> {
  if (maxBytes <= 0)
    return '';

  let rootReal: string;
  try {
    rootReal = await realpath(dir);
  } catch {
    return '';
  }

  const chunks: string[] = [];
  const agents = await readInside(rootReal, path.join(dir, 'AGENTS.md'));

  if (isPresent(agents))
    chunks.push(`# AGENTS.md\n${agents}`);

  const files = await listRuleFiles(rootReal, path.join(dir, '.cursor', 'rules'));
  for (const file of files) {
    const text = await readInside(rootReal, file);

    if (!isPresent(text))
      continue;

    const relative = path.relative(dir, file).replaceAll('\\', '/');
    chunks.push(`# ${relative}\n${text}`);
  }

  if (chunks.length === 0)
    return '';

  const combined = chunks.join('\n\n');
  const body = combined.length > maxBytes
    ? `${combined.slice(0, maxBytes)}\ntruncated`
    : combined;
  return `\n\n# Repository rules\n${body}`;
}

async function listRuleFiles(rootReal: string, dir: string): Promise<string[]> {
  const found: string[] = [];
  await walkRules(rootReal, dir, found);
  found.sort();
  return found;
}

async function walkRules(rootReal: string, dir: string, found: string[]): Promise<void> {
  let resolvedDir: string;
  try {
    resolvedDir = await realpath(dir);
  } catch {
    return;
  }

  if (!isInside(rootReal, resolvedDir))
    return;

  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (isEnvFileName(entry.name))
      continue;

    const full = path.join(dir, entry.name);
    let resolved: string;
    try {
      resolved = await realpath(full);
    } catch {
      continue;
    }

    if (!isInside(rootReal, resolved))
      continue;

    let info;
    try {
      info = await stat(resolved);
    } catch {
      continue;
    }

    if (info.isDirectory())
      await walkRules(rootReal, full, found);
    else if (info.isFile())
      found.push(full);
  }
}

async function readInside(rootReal: string, candidate: string): Promise<string | undefined> {
  let resolved: string;
  try {
    resolved = await realpath(candidate);
  } catch {
    return;
  }

  if (!isInside(rootReal, resolved))
    return;

  const baseName = path.basename(resolved);
  if (isEnvFileName(baseName))
    return;

  try {
    const info = await stat(resolved);

    if (!info.isFile())
      return;

    return await readFile(resolved, 'utf8');
  } catch {
    // Unreadable files are omitted from the rules tail.
  }
}

function isInside(rootReal: string, candidateReal: string): boolean {
  const root = foldCase(path.resolve(rootReal));
  const candidate = foldCase(path.resolve(candidateReal));
  const relative = path.relative(root, candidate);

  if (relative === '')
    return true;

  return !relative.startsWith('..') && !path.isAbsolute(relative);
}

function foldCase(value: string): string {
  return process.platform === 'win32'
    ? value.toLowerCase()
    : value;
}
