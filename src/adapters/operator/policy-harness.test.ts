/**
 * File policy editor: validation before write and YAML round-trip.
 * Temp directories only.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { parsePolicyConfig, PolicyConfigError } from '../../config/policy-config.ts';
import { LivePolicySource } from '../../core/operator/index.ts';
import type { PolicyConfig } from '../../core/policy/index.ts';
import { FilePolicyHarnessEditor, OperatorHarnessError } from './policy-harness.ts';

const POLICY_YAML = `
defaults:
  review_on: [open, ready, push, manual]
  strictness: lenient
  ignored_globs:
    - "**/*.lock"
    - "**/dist/**"
  decomposition:
    mode: single
  model: cursor-grok-4.6
  locale: en
projects:
  group/sub/app:
    strictness: strict
    review_on: [manual]
  group/other:
    locale: ru
    ignored_globs:
      - "**/*.min.js"
`;

function withRoot(run: (policyPath: string) => Promise<void>): Promise<void> {
  const root = mkdtempSync(path.join(tmpdir(), 'mira-operator-'));
  const policyPath = path.join(root, 'config.yml');

  return run(policyPath).finally(() => {
    rmSync(root, { recursive: true, force: true });
  });
}

function editorFor(policyPath: string): FilePolicyHarnessEditor {
  return new FilePolicyHarnessEditor({ policyPath });
}

void test('a blank policyPath is rejected', () => {
  assert.throws(
    () => new FilePolicyHarnessEditor({ policyPath: ' ' }),
    (err: unknown) =>
      err instanceof OperatorHarnessError && err.message === 'policyPath is required',
  );
});

void test('invalid policy does not leave a file and does not clobber an existing one', async () => {
  await withRoot(async (policyPath) => {
    const editor = editorFor(policyPath);
    const bad = {
      defaults: { ...parsePolicyConfig(POLICY_YAML).defaults, strictness: 'ultra' },
      projects: {},
    } as unknown as PolicyConfig;

    await assert.rejects(
      () => editor.writePolicy(bad),
      (err: unknown) => err instanceof PolicyConfigError,
    );
    assert.equal(existsSync(policyPath), false);

    writeFileSync(policyPath, 'sentinel: true\n');
    await assert.rejects(
      () => editor.writePolicy(bad),
      (err: unknown) => err instanceof PolicyConfigError,
    );

    const emptyModelOverride = parsePolicyConfig(POLICY_YAML);
    emptyModelOverride.projects['group/empty'] = { model: '' };
    await assert.rejects(
      () => editor.writePolicy(emptyModelOverride),
      (err: unknown) => err instanceof PolicyConfigError,
    );
    assert.equal(readFileSync(policyPath, 'utf8'), 'sentinel: true\n');
  });
});

void test('valid policy round-trips through write and read', async () => {
  await withRoot(async (policyPath) => {
    const source = parsePolicyConfig(POLICY_YAML);
    const editor = editorFor(policyPath);
    const written = await editor.writePolicy(source);

    assert.deepEqual(written, source);
    assert.deepEqual(await editor.readPolicy(), source);
    assert.deepEqual(parsePolicyConfig(readFileSync(policyPath, 'utf8')), source);

    const before = readFileSync(policyPath, 'utf8');
    const again = await editor.writePolicy(written);
    assert.deepEqual(again, source);
    assert.equal(readFileSync(policyPath, 'utf8'), before);

    const minimal = parsePolicyConfig(`
defaults:
  strictness: balanced
`);
    assert.equal(minimal.defaults.model, '');
    const minimalWritten = await editor.writePolicy(minimal);
    assert.deepEqual(minimalWritten, minimal);
    assert.equal(readFileSync(policyPath, 'utf8').includes('model:'), false);
  });
});

void test('LivePolicySource replaces the in-memory config without writing', async () => {
  await withRoot(async (policyPath) => {
    const initial = parsePolicyConfig(POLICY_YAML);
    const source = new LivePolicySource(initial);
    assert.equal(source.current(), initial);

    const editor = editorFor(policyPath);
    const written = await editor.writePolicy(initial);
    source.replace(written);
    assert.deepEqual(source.current(), written);
    assert.equal(existsSync(policyPath), true);
  });
});
