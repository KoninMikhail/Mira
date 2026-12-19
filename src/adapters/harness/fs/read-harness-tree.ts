/**
 * Read a harness directory into plain data: harness.yml plus one
 * subdirectory per pack. Only YAML syntax is checked here; meaning is
 * checked by the pure harness resolver.
 */
import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

import { parse as parseYaml } from 'yaml';

import { errorMessage } from '../../../shared/lib/errors/index.ts';
import {
  HARNESS_FILES,
  HarnessError,
  OPTIONAL_HARNESS_FILES,
  type HarnessFile,
  type OptionalHarnessFile,
  type RawHarness,
  type RawPack,
} from '../../../worker/ports/harness.ts';

function isEnoent(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}

async function readOptional(filePath: string): Promise<string | undefined> {
  try {
    return await readFile(filePath, 'utf8');
  } catch (error) {
    if (isEnoent(error))
      return undefined;
    throw error;
  }
}

function parseYamlText(text: string, where: string): unknown {
  try {
    return parseYaml(text) as unknown;
  } catch (error) {
    throw new HarnessError(`${where}: ${errorMessage(error)}`);
  }
}

const HOME_MAX_BYTES = 16 * 1024 * 1024;

async function readHome(packDir: string, name: string): Promise<RawPack['home']> {
  const dir = path.join(packDir, 'home');
  let info;
  try {
    info = await stat(dir);
  } catch (error) {
    if (isEnoent(error))
      return undefined;
    throw error;
  }
  if (!info.isDirectory())
    throw new HarnessError(`pack "${name}": home must be a directory`);
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  const files: Array<[string, string]> = [];
  let total = 0;
  for (const entry of entries) {
    if (!entry.isFile())
      continue;
    const full = path.join(entry.parentPath, entry.name);
    const bytes = await readFile(full);
    total += bytes.length;
    if (total > HOME_MAX_BYTES)
      throw new HarnessError(`pack "${name}": home/ is larger than 16 MiB`);
    const relative = path.relative(dir, full).split(path.sep).join('/');
    files.push([relative, createHash('sha256').update(bytes).digest('hex')]);
  }
  files.sort(([left], [right]) => left.localeCompare(right));
  const digest = createHash('sha256').update(JSON.stringify(files), 'utf8').digest('hex');
  return { dir: path.resolve(dir), digest };
}

async function readPack(dir: string, name: string): Promise<RawPack> {
  const packDir = path.join(dir, name);
  const configText = await readOptional(path.join(packDir, 'pack.yml'));
  const config =
    configText === undefined
      ? undefined
      : parseYamlText(configText, `pack "${name}": pack.yml`);
  const files: Partial<Record<HarnessFile | OptionalHarnessFile, string>> = {};
  for (const file of [...HARNESS_FILES, ...OPTIONAL_HARNESS_FILES]) {
    const text = await readOptional(path.join(packDir, ...file.split('/')));
    if (text !== undefined)
      files[file] = text;
  }
  const home = await readHome(packDir, name);
  return !home
    ? { config, files }
    : { config, files, home };
}

export async function readHarnessTree(dir: string): Promise<RawHarness> {
  const manifestText = await readOptional(path.join(dir, 'harness.yml'));
  if (manifestText === undefined)
    throw new HarnessError(`harness.yml not found in ${dir}`);
  const manifest = parseYamlText(manifestText, 'harness.yml');
  const entries = await readdir(dir, { withFileTypes: true });
  const packs: Record<string, RawPack> = {};
  for (const entry of entries) {
    const isPack = entry.isDirectory() && !entry.name.startsWith('.');
    if (isPack)
      packs[entry.name] = await readPack(dir, entry.name);
  }
  return { manifest, packs };
}
