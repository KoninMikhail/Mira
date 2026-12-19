#!/usr/bin/env node
/**
 * Cursor `stop` hook: when the agent finishes a turn with code changes that were not checked
 * yet, run the same checks as CI and send the agent back with the failure output.
 *
 * Fails open: any error in this script prints `{}` so a broken hook never blocks the agent.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const WATCHED = [
  'src',
  'scripts',
  'test',
  '.cursor/hooks',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'tsconfig.test.json',
  '.oxlintrc.json',
];
const CHECKS = ['typecheck', 'lint', 'test'];
const TAIL_LINES = 80;

function git(args) {
  const result = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (result.status !== 0)
    throw new Error(`git ${args.join(' ')} failed`);
  return result.stdout;
}

function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

/** Hash of the watched files' state relative to HEAD; `null` when they match HEAD. */
function workingTreeFingerprint() {
  const diff = git(['diff', 'HEAD', '--binary', '--', ...WATCHED]);
  const untracked = git(['ls-files', '--others', '--exclude-standard', '-z', '--', ...WATCHED])
    .split('\0')
    .filter(Boolean)
    .sort();

  if (!diff && untracked.length === 0)
    return null;

  const hash = createHash('sha256').update(diff);
  for (const file of untracked) hash.update(`\0${file}\0`).update(readFileSync(file));
  return hash.digest('hex');
}

function stateFile() {
  const root = git(['rev-parse', '--show-toplevel']).trim();
  return path.join(tmpdir(), `mira-verify-on-stop-${sha256(root).slice(0, 12)}.txt`);
}

function readLastFingerprint(file) {
  try {
    return readFileSync(file, 'utf8').trim();
  } catch {
    return '';
  }
}

function tail(text) {
  return text.trimEnd().split(/\r?\n/).slice(-TAIL_LINES).join('\n');
}

function runChecks() {
  for (const check of CHECKS) {
    const result = spawnSync(`npm run ${check}`, {
      shell: true,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
    if (result.status !== 0)
      return { check, output: tail(output) };
  }
  return null;
}

function followup(failure) {
  return [
    `verify-on-stop: \`npm run ${failure.check}\` failed on the current working tree.`,
    '',
    '```text',
    failure.output,
    '```',
    '',
    'Follow the fix-failing-checks skill (.agents/skills/fix-failing-checks/SKILL.md).',
    'If the failure comes only from files you did not change in this session, do not fix it:',
    'tell the user which check fails and where, then stop.',
  ].join('\n');
}

function main() {
  const input = JSON.parse(readFileSync(0, 'utf8') || '{}');
  if (input.status !== 'completed')
    return {};

  const fingerprint = workingTreeFingerprint();
  if (!fingerprint)
    return {};

  const file = stateFile();
  if (readLastFingerprint(file) === fingerprint)
    return {};

  const failure = runChecks();
  writeFileSync(file, fingerprint);
  return failure
    ? { followup_message: followup(failure) }
    : {};
}

let output = {};
try {
  output = main();
} catch {
  output = {};
}
process.stdout.write(JSON.stringify(output));
