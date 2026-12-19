/**
 * Execution settings: route and sweeper timings. Mode and project list are rejected.
 * Tests pass an env object and never read `process.env`.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readExecutionSettings } from './execution.ts';

const DEFAULTS = {
  defaultRoute: 'default',
  sweepMs: 5000,
  graceMs: 30000,
} as const;

void test('readExecutionSettings defaults to the worker route timings', () => {
  const read = readExecutionSettings({});
  assert.equal(Object.hasOwn(read, 'defaultModel'), false);
  assert.equal(Object.hasOwn(read, 'mode'), false);
  assert.equal(Object.hasOwn(read, 'projects'), false);
  assert.deepEqual(read, DEFAULTS);
});

void test('readExecutionSettings accepts a trimmed worker execution value', () => {
  assert.deepEqual(readExecutionSettings({ MIRA_EXECUTION: ' Worker ' }), DEFAULTS);
});

void test('readExecutionSettings rejects inline execution', () => {
  assert.throws(
    () => readExecutionSettings({ MIRA_EXECUTION: 'inline' }),
    new Error(
      'MIRA_EXECUTION=inline is no longer supported: core always dispatches to the worker; unset MIRA_EXECUTION',
    ),
  );
});

void test('readExecutionSettings rejects a mixed-case retired execution value', () => {
  assert.throws(
    () => readExecutionSettings({ MIRA_EXECUTION: 'Shadow' }),
    new Error(
      'MIRA_EXECUTION=Shadow is no longer supported: core always dispatches to the worker; unset MIRA_EXECUTION',
    ),
  );
});

void test('readExecutionSettings rejects an unknown execution value', () => {
  assert.throws(
    () => readExecutionSettings({ MIRA_EXECUTION: 'remote' }),
    new Error(
      'MIRA_EXECUTION=remote is no longer supported: core always dispatches to the worker; unset MIRA_EXECUTION',
    ),
  );
});

void test('readExecutionSettings rejects a project execution list', () => {
  assert.throws(
    () => readExecutionSettings({ MIRA_EXECUTION_PROJECTS: 'group/app' }),
    new Error(
      'MIRA_EXECUTION_PROJECTS is no longer supported: every project uses the worker; unset it',
    ),
  );
});

void test('readExecutionSettings ignores a blank project execution list', () => {
  assert.deepEqual(readExecutionSettings({ MIRA_EXECUTION_PROJECTS: ' , ' }), DEFAULTS);
});

void test('readExecutionSettings reads MIRA_WORKER_DEFAULT_ROUTE', () => {
  assert.equal(readExecutionSettings({ MIRA_WORKER_DEFAULT_ROUTE: 'gpu' }).defaultRoute, 'gpu');
});

void test('readExecutionSettings rejects a default route that fails the route pattern', () => {
  assert.throws(
    () => readExecutionSettings({ MIRA_WORKER_DEFAULT_ROUTE: 'GPU' }),
    /MIRA_WORKER_DEFAULT_ROUTE/,
  );
});

void test('readExecutionSettings trims MIRA_WORKER_DEFAULT_MODEL', () => {
  assert.equal(
    readExecutionSettings({ MIRA_WORKER_DEFAULT_MODEL: ' gpt-5 ' }).defaultModel,
    'gpt-5',
  );
});

void test('readExecutionSettings omits a blank default model', () => {
  const read = readExecutionSettings({ MIRA_WORKER_DEFAULT_MODEL: '  ' });
  assert.equal(Object.hasOwn(read, 'defaultModel'), false);
  assert.deepEqual(read, DEFAULTS);
});

void test('readExecutionSettings rejects a sweep interval outside 1000..600000', () => {
  assert.throws(
    () => readExecutionSettings({ MIRA_WORKER_SWEEP_MS: '250' }),
    /MIRA_WORKER_SWEEP_MS/,
  );
});

void test('readExecutionSettings rejects a non-integer grace interval', () => {
  assert.throws(
    () => readExecutionSettings({ MIRA_WORKER_GRACE_MS: 'abc' }),
    /MIRA_WORKER_GRACE_MS/,
  );
});
