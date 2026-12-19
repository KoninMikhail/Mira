#!/usr/bin/env node
import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { format } from 'oxfmt';

import { expandLineBreaks } from './expand-line-breaks.mjs';

const FORMATTABLE_EXTENSIONS = new Set([
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.json',
  '.jsonc',
  '.json5',
  '.yml',
  '.yaml',
  '.toml',
  '.css',
  '.scss',
  '.less',
  '.html',
  '.vue',
  '.svelte',
  '.astro',
  '.mdx',
  '.graphql',
]);
const SKIP_NAMES = new Set([
  'package-lock.json',
  'npm-shrinkwrap.json',
  'pnpm-lock.yaml',
  'yarn.lock',
]);

const root = process.cwd();
const args = process.argv.slice(2);
const check = args.includes('--check');
const targets = args.filter((arg) => arg !== '--check');

const rawConfig = JSON.parse(await readFile(path.join(root, '.oxfmtrc.json'), 'utf8'));
const ignorePatterns = rawConfig.ignorePatterns ?? [];
const config = { ...rawConfig };
delete config.$schema;
delete config.ignorePatterns;

function toPosix(value) {
  return value.replaceAll('\\', '/');
}

function matchesPattern(relative, pattern) {
  const prefix = pattern.replace(/\/\*\*$/, '');
  if (!prefix.includes('*'))
    return relative === prefix || relative.startsWith(`${prefix}/`);
  return path.matchesGlob(relative, pattern);
}

function isIgnored(relative) {
  return ignorePatterns.some((pattern) => matchesPattern(relative, pattern));
}

function isTarget(relative) {
  const baseName = path.basename(relative);
  if (SKIP_NAMES.has(baseName))
    return false;
  return FORMATTABLE_EXTENSIONS.has(path.extname(relative).toLowerCase());
}

async function collectFiles(entries) {
  const files = [];
  const walk = async (absolute) => {
    const info = await stat(absolute);
    if (info.isFile()) {
      const relative = toPosix(path.relative(root, absolute));
      const include = !isIgnored(relative) && isTarget(relative);
      if (include)
        files.push(absolute);
      return;
    }
    if (!info.isDirectory())
      return;

    for (const entry of await readdir(absolute, { withFileTypes: true })) {
      const child = path.join(absolute, entry.name);
      const relative = toPosix(path.relative(root, child));

      if (entry.isDirectory()) {
        const skipDir =
          entry.name === '.git' || entry.name === 'node_modules' || isIgnored(relative);
        if (skipDir)
          continue;
        await walk(child);
        continue;
      }
      const include = entry.isFile() && !isIgnored(relative) && isTarget(relative);
      if (include)
        files.push(child);
    }
  };

  for (const target of entries) await walk(path.resolve(root, target));
  return files.sort();
}

const files = await collectFiles(targets.length === 0
  ? ['.']
  : targets);
const changed = [];
const errors = [];

for (const file of files) {
  const relative = toPosix(path.relative(root, file));
  const source = await readFile(file, 'utf8');
  const result = await format(relative, source, config);

  if (result.errors.length > 0) {
    errors.push(`${relative}: ${result.errors.map((error) => error.message).join('; ')}`);
    continue;
  }

  const formatted = expandLineBreaks(relative, result.code);
  if (formatted === source)
    continue;

  changed.push(relative);
  if (!check)
    await writeFile(file, formatted);
}

if (errors.length > 0) {
  for (const error of errors) console.error(error);
  process.exitCode = 1;
} else if (check && changed.length > 0) {
  for (const file of changed) console.log(file);
  console.log(`Format issues found in ${String(changed.length)} file(s). Run npm run format.`);
  process.exitCode = 1;
} else if (check)
  console.log(`All matched files use the correct format (${String(files.length)} files).`);
else
  console.log(`Formatted ${String(changed.length)} of ${String(files.length)} file(s).`);
