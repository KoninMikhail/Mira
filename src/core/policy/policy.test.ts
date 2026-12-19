/**
 * Unit tests for policy YAML parsing, validation errors, and per-project
 * policy resolution (defaults ← project override).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parsePolicyConfig, PolicyConfigError } from '../../config/policy-config.ts';
import { defaultProjectPolicy } from './defaults.ts';
import { resolvePolicy } from './resolve-policy.ts';

const VALID_YAML = `
defaults:
  review_on: [open, ready, manual]
  strictness: balanced
  ignored_globs:
    - "**/*.lock"
    - "**/dist/**"
  decomposition:
    mode: single

projects:
  devops/ai-agents/pilot-a:
    strictness: strict
    review_on: [open, ready, push, manual]
`;

void test('parsePolicyConfig accepts a valid YAML document', () => {
  const config = parsePolicyConfig(VALID_YAML);

  assert.equal(config.defaults.strictness, 'balanced');
  assert.equal(config.defaults.model, '');
  assert.equal(defaultProjectPolicy.model, '');
  assert.equal(defaultProjectPolicy.model.includes('cursor-'), false);
  assert.equal(config.defaults.reviewOn.open, true);
  assert.equal(config.defaults.reviewOn.ready, true);
  assert.equal(config.defaults.reviewOn.push, false);
  assert.equal(config.defaults.reviewOn.manual, true);
  assert.equal(config.defaults.decomposition.mode, 'single');
  assert.equal(config.defaults.locale, 'ru');
  assert.equal(Object.hasOwn(config, 'discovery'), false);
});

void test('parsePolicyConfig rejects a context budget', () => {
  const removed =
    'removed; the review budget now lives in the worker harness pack (review.maxChunkTokens)';

  assert.throws(
    () =>
      parsePolicyConfig(`defaults:
  context_budget:
    max_chunk_tokens: 10
    estimate: bytes
`),
    (err: unknown) => {
      assert.ok(err instanceof PolicyConfigError);
      assert.equal(err.message, `config.defaults.context_budget: ${removed}`);
      return true;
    },
  );

  assert.throws(
    () =>
      parsePolicyConfig(`defaults: {}
projects:
  group/app:
    contextBudget:
      maxChunkTokens: 10
      estimate: bytes
`),
    (err: unknown) => {
      assert.ok(err instanceof PolicyConfigError);
      assert.equal(err.message, `config.projects.group/app.contextBudget: ${removed}`);
      return true;
    },
  );
});

void test('parsePolicyConfig rejects the removed discovery key', () => {
  assert.doesNotThrow(() => parsePolicyConfig('defaults: {}'));

  for (const value of ['null', 'false', '0', "''", '{}', '{ mode: explicit, projects: [] }'])
    assert.throws(() => parsePolicyConfig(`defaults: {}\ndiscovery: ${value}`), {
      message: 'config.discovery: removed; delete this key (projects connect through webhooks)',
    });
});

void test('parsePolicyConfig throws on invalid strictness with a clear message', () => {
  const yaml = `
defaults:
  strictness: ultra
`;

  assert.throws(
    () => parsePolicyConfig(yaml),
    (err: unknown) => {
      assert.ok(err instanceof PolicyConfigError);
      assert.match(err.message, /config\.defaults\.strictness/);
      assert.match(err.message, /ultra/);
      return true;
    },
  );
});

void test('parsePolicyConfig rejects a stack profile', () => {
  const removed = 'removed; stack advice now lives in a worker harness pack prompt';

  assert.throws(
    () =>
      parsePolicyConfig(`defaults:
  profile: node
`),
    (err: unknown) => {
      assert.ok(err instanceof PolicyConfigError);
      assert.equal(err.message, `config.defaults.profile: ${removed}`);
      return true;
    },
  );
});

void test('parsePolicyConfig reads locale and rejects an unknown one', () => {
  const yaml = `
defaults:
  locale: en
projects:
  g/app:
    locale: ru
`;
  const config = parsePolicyConfig(yaml);
  assert.equal(config.defaults.locale, 'en');
  assert.equal(resolvePolicy(config, 'g/app').locale, 'ru');
  assert.equal(resolvePolicy(config, 'g/other').locale, 'en');

  const bad = `
defaults:
  locale: de
`;
  assert.throws(
    () => parsePolicyConfig(bad),
    (err: unknown) => {
      assert.ok(err instanceof PolicyConfigError);
      assert.match(err.message, /config\.defaults\.locale/);
      return true;
    },
  );
});
