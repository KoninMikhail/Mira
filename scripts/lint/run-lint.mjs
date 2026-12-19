#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const root = process.cwd();
const args = process.argv.slice(2);
const fix = args.includes('--fix');
const paths = args.filter((arg) => arg !== '--fix');

function run(script, scriptArgs) {
  const result = spawnSync(process.execPath, [script, ...scriptArgs], {
    cwd: root,
    stdio: 'inherit',
  });
  if (result.error)
    throw result.error;
  return result.status ?? 1;
}

const oxlintStatus = run(
  path.join(root, 'node_modules', 'oxlint', 'bin', 'oxlint'),
  fix
    ? ['--fix', ...paths]
    : paths,
);
if (oxlintStatus !== 0)
  process.exit(oxlintStatus);

const shortcutStatus = run(
  path.join(root, 'scripts', 'lint', 'prefer-boolean-shortcut.mjs'),
  fix
    ? ['--fix', ...paths]
    : paths,
);
process.exit(shortcutStatus);
