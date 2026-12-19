/** Strict parsers for harness.yml and pack.yml. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { HarnessError } from '../ports/index.ts';
import { parseHarnessManifest, parsePackConfig } from './manifest.ts';

function message(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof HarnessError);
    return error.message;
  }
  assert.fail('expected a HarnessError');
}

test('parseHarnessManifest accepts a manifest without model rules', () => {
  assert.deepEqual(parseHarnessManifest({ version: 1, default: 'default' }), {
    version: 1,
    defaultPack: 'default',
    models: [],
  });
});

test('parseHarnessManifest keeps model rules', () => {
  const models = [{ match: 'gpt-*', pack: 'gpt' }];
  assert.deepEqual(parseHarnessManifest({ version: 1, default: 'default', models }).models, models);
});

test('parseHarnessManifest rejects a non-mapping', () => {
  const text = 'harness: harness.yml must be a mapping';
  for (const value of [null, [], 'x'])
    assert.equal(
      message(() => parseHarnessManifest(value)),
      text,
    );
});

test('parseHarnessManifest rejects an unknown key', () => {
  assert.equal(
    message(() => parseHarnessManifest({ version: 1, default: 'd', extra: 1 })),
    'harness: harness.yml: unknown key "extra"',
  );
});

test('parseHarnessManifest requires version 1', () => {
  const text = 'harness: harness.yml: version must be 1';
  assert.equal(
    message(() => parseHarnessManifest({ default: 'd' })),
    text,
  );
  assert.equal(
    message(() => parseHarnessManifest({ version: 2, default: 'd' })),
    text,
  );
});

test('parseHarnessManifest requires a pack name for default', () => {
  const text = 'harness: harness.yml: default must be a pack name';
  assert.equal(
    message(() => parseHarnessManifest({ version: 1 })),
    text,
  );
  assert.equal(
    message(() => parseHarnessManifest({ version: 1, default: '  ' })),
    text,
  );
});

test('parseHarnessManifest requires models to be a list', () => {
  assert.equal(
    message(() => parseHarnessManifest({ version: 1, default: 'd', models: {} })),
    'harness: harness.yml: models must be a list',
  );
});

test('parseHarnessManifest requires string match and pack', () => {
  assert.equal(
    message(() => parseHarnessManifest({ version: 1, default: 'd', models: [{ match: 'a' }] })),
    'harness: harness.yml: models[0] needs string match and pack',
  );
});

test('parseHarnessManifest rejects an unknown model rule key', () => {
  assert.equal(
    message(() =>
      parseHarnessManifest({
        version: 1,
        default: 'd',
        models: [{ match: 'a', pack: 'b', note: 1 }],
      }),
    ),
    'harness: harness.yml: models[0]: unknown key "note"',
  );
});

test('parsePackConfig treats a missing file as an empty config', () => {
  assert.deepEqual(parsePackConfig('p', undefined), {});
  assert.deepEqual(parsePackConfig('p', null), {});
});

test('parsePackConfig returns a full config unchanged', () => {
  const config = {
    extends: 'default',
    review: { maxChunkTokens: 1000, estimate: 'tokenizer' as const, attempts: 3 },
    repoRules: { maxBytes: 0 },
  };
  assert.deepEqual(parsePackConfig('p', config), config);
});

test('parsePackConfig rejects a non-mapping', () => {
  assert.equal(
    message(() => parsePackConfig('p', [])),
    'harness: pack "p": pack.yml must be a mapping',
  );
});

test('parsePackConfig rejects an unknown key', () => {
  assert.equal(
    message(() => parsePackConfig('p', { model: 'x' })),
    'harness: pack "p": unknown key "model"',
  );
});

test('parsePackConfig keeps an empty mcp list', () => {
  assert.deepEqual(parsePackConfig('p', { mcp: [] }).mcp, []);
});

test('parsePackConfig rejects an unknown review key', () => {
  assert.equal(
    message(() => parsePackConfig('p', { review: { budget: 1 } })),
    'harness: pack "p": unknown key "review.budget"',
  );
});

test('parsePackConfig rejects an unknown repoRules key', () => {
  assert.equal(
    message(() => parsePackConfig('p', { repoRules: { max: 1 } })),
    'harness: pack "p": unknown key "repoRules.max"',
  );
});

test('parsePackConfig requires extends to be a pack name', () => {
  assert.equal(
    message(() => parsePackConfig('p', { extends: '' })),
    'harness: pack "p": extends must be a pack name',
  );
});

test('parsePackConfig requires review and repoRules to be mappings', () => {
  assert.equal(
    message(() => parsePackConfig('p', { review: 5 })),
    'harness: pack "p": review must be a mapping',
  );
  assert.equal(
    message(() => parsePackConfig('p', { repoRules: 'x' })),
    'harness: pack "p": repoRules must be a mapping',
  );
});

test('parsePackConfig rejects a bad maxChunkTokens', () => {
  const text = 'harness: pack "p": review.maxChunkTokens must be an integer from 1 to 10000000';
  for (const maxChunkTokens of [0, 1.5, '10', 10_000_001])
    assert.equal(
      message(() => parsePackConfig('p', { review: { maxChunkTokens } })),
      text,
    );
});

test('parsePackConfig rejects a bad estimate', () => {
  assert.equal(
    message(() => parsePackConfig('p', { review: { estimate: 'words' } })),
    'harness: pack "p": review.estimate must be bytes or tokenizer',
  );
});

test('parsePackConfig rejects a bad attempts count', () => {
  const text = 'harness: pack "p": review.attempts must be an integer from 1 to 5';
  for (const attempts of [0, 6])
    assert.equal(
      message(() => parsePackConfig('p', { review: { attempts } })),
      text,
    );
});

test('parsePackConfig rejects a bad maxBytes', () => {
  const text = 'harness: pack "p": repoRules.maxBytes must be an integer from 0 to 1048576';
  for (const maxBytes of [-1, 1_048_577])
    assert.equal(
      message(() => parsePackConfig('p', { repoRules: { maxBytes } })),
      text,
    );
});

test('parsePackConfig keeps unique engines in order', () => {
  assert.deepEqual(parsePackConfig('p', { engines: ['openai', 'cli', 'openai'] }).engines, [
    'openai',
    'cli',
  ]);
});

test('parsePackConfig rejects an empty or non-list engines value', () => {
  const text = 'harness: pack "p": engines must be a non-empty list of engine names';
  assert.equal(
    message(() => parsePackConfig('p', { engines: [] })),
    text,
  );
  assert.equal(
    message(() => parsePackConfig('p', { engines: 'openai' })),
    text,
  );
});

test('parsePackConfig rejects an engine name that does not match the pattern', () => {
  assert.equal(
    message(() => parsePackConfig('p', { engines: ['Open AI'] })),
    'harness: pack "p": engines: "Open AI" is not an engine name',
  );
  assert.equal(
    message(() => parsePackConfig('p', { engines: [3] })),
    'harness: pack "p": engines: 3 is not an engine name',
  );
});

test('parsePackConfig keeps a params mapping', () => {
  const params = { temperature: 0.1, nested: { a: 1 } };
  assert.deepEqual(parsePackConfig('p', { params }).params, params);
});

test('parsePackConfig rejects a params value that is not a mapping', () => {
  const text = 'harness: pack "p": params must be a mapping';
  assert.equal(
    message(() => parsePackConfig('p', { params: [1] })),
    text,
  );
  assert.equal(
    message(() => parsePackConfig('p', { params: 'x' })),
    text,
  );
});

test('parsePackConfig accepts review.mode chunked and agent', () => {
  assert.deepEqual(parsePackConfig('p', { review: { mode: 'agent' } }).review, { mode: 'agent' });
  assert.deepEqual(parsePackConfig('p', { review: { mode: 'chunked' } }).review, {
    mode: 'chunked',
  });
});

test('parsePackConfig rejects a review.mode that is not chunked or agent', () => {
  const text = 'harness: pack "p": review.mode must be chunked or agent';
  assert.equal(
    message(() => parsePackConfig('p', { review: { mode: 'auto' } })),
    text,
  );
  assert.equal(
    message(() => parsePackConfig('p', { review: { mode: 1 } })),
    text,
  );
});
