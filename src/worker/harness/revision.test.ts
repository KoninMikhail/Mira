/** `<name>@<sha8>` over the resolved files and settings of one pack. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { HARNESS_FILES, type HarnessFile, type McpServerSpec } from '../ports/index.ts';
import { DEFAULT_REPO_RULES, DEFAULT_REVIEW_SETTINGS } from './constants.ts';
import { packRevision, type PackContent } from './revision.ts';

function content(): PackContent {
  const files = Object.fromEntries(HARNESS_FILES.map((file) => [file, 'x'])) as Record<
    HarnessFile,
    string
  >;
  return {
    files,
    review: { ...DEFAULT_REVIEW_SETTINGS },
    repoRules: { ...DEFAULT_REPO_RULES },
    engines: undefined,
    params: {},
    home: undefined,
    mcp: [],
  };
}

const STDIO_SERVER: McpServerSpec = {
  name: 'tasks',
  transport: 'stdio',
  command: 'npx',
  args: [],
  env: {},
};

test('packRevision is the pack name and eight hex chars', () => {
  assert.match(packRevision('default', content()), /^default@[0-9a-f]{8}$/);
});

test('packRevision is stable for the same content', () => {
  const value = content();
  assert.equal(packRevision('default', value), packRevision('default', value));
});

test('packRevision changes when a file changes', () => {
  const left = content();
  const right = content();
  right.files = { ...right.files, 'prompts/review.md': 'y' };
  assert.notEqual(packRevision('default', left), packRevision('default', right));
});

test('packRevision changes when review.attempts changes', () => {
  const left = content();
  const right = content();
  right.review = { ...right.review, attempts: right.review.attempts + 1 };
  assert.notEqual(packRevision('default', left), packRevision('default', right));
});

test('packRevision changes when repoRules.maxBytes changes', () => {
  const left = content();
  const right = content();
  right.repoRules = { ...right.repoRules, maxBytes: right.repoRules.maxBytes + 1 };
  assert.notEqual(packRevision('default', left), packRevision('default', right));
});

test('packRevision changes when engines change', () => {
  const left = content();
  const right = content();
  right.engines = ['openai'];
  assert.notEqual(packRevision('default', left), packRevision('default', right));
});

test('packRevision changes when params change', () => {
  const left = content();
  const right = content();
  right.params = { a: 1 };
  assert.notEqual(packRevision('default', left), packRevision('default', right));
});

test('packRevision changes when the home digest changes', () => {
  const none = content();
  const one = content();
  const two = content();
  one.home = 'd1';
  two.home = 'd2';
  const revisions = new Set([
    packRevision('default', none),
    packRevision('default', one),
    packRevision('default', two),
  ]);
  assert.equal(revisions.size, 3);
});

test('packRevision changes when review.mode changes', () => {
  const chunked = content();
  const agent = content();
  chunked.review = { ...chunked.review, mode: 'chunked' };
  agent.review = { ...agent.review, mode: 'agent' };
  assert.notEqual(packRevision('default', chunked), packRevision('default', agent));
});

test('packRevision changes when mcp servers change', () => {
  const left = content();
  const right = content();
  right.mcp = [STDIO_SERVER];
  assert.notEqual(packRevision('default', left), packRevision('default', right));
});

test('packRevision changes when an agent prompt file is added', () => {
  const left = content();
  const right = content();
  right.files = { ...right.files, 'prompts/review-agent.md': 'x' };
  assert.notEqual(packRevision('default', left), packRevision('default', right));
});

test('packRevision keeps the hash when only the name changes', () => {
  const value = content();
  const left = packRevision('default', value);
  const right = packRevision('other', value);
  assert.equal(left.slice(left.indexOf('@') + 1), right.slice(right.indexOf('@') + 1));
  assert.notEqual(left.slice(0, left.indexOf('@')), right.slice(0, right.indexOf('@')));
});
