/** Pure hook decision: one Mira webhook, current settings, lowest id kept. */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { ProjectHook } from '../ports/index.ts';
import { decideHookActions } from './decide-hook.ts';

const URL_ = 'https://mira.example.com/webhook';

function hook(id: number, overrides: Partial<ProjectHook> = {}): ProjectHook {
  return {
    id,
    url: URL_,
    mergeRequestsEvents: true,
    noteEvents: true,
    pipelineEvents: true,
    pushEvents: false,
    enableSslVerification: true,
    ...overrides,
  };
}

void test('no hooks creates one', () => {
  assert.deepEqual(decideHookActions({ hooks: [], url: URL_, synced: true }), [{ kind: 'create' }]);
});

void test('a foreign hook creates one', () => {
  assert.deepEqual(
    decideHookActions({
      hooks: [hook(1, { url: 'https://other.example.com/hook' })],
      url: URL_,
      synced: true,
    }),
    [{ kind: 'create' }],
  );
});

void test('one correct hook that is already synced is unchanged', () => {
  assert.deepEqual(decideHookActions({ hooks: [hook(7)], url: URL_, synced: true }), []);
  assert.deepEqual(
    decideHookActions({ hooks: [hook(7, { pipelineEvents: false })], url: URL_, synced: true }),
    [{ kind: 'update', hookId: 7 }],
  );
});

void test('one correct hook that is not synced is updated', () => {
  assert.deepEqual(decideHookActions({ hooks: [hook(7)], url: URL_, synced: false }), [
    { kind: 'update', hookId: 7 },
  ]);
});

void test('push events on a synced hook are updated', () => {
  assert.deepEqual(
    decideHookActions({ hooks: [hook(7, { pushEvents: true })], url: URL_, synced: true }),
    [{ kind: 'update', hookId: 7 }],
  );
});

void test('note events off a synced hook are updated', () => {
  assert.deepEqual(
    decideHookActions({ hooks: [hook(7, { noteEvents: false })], url: URL_, synced: true }),
    [{ kind: 'update', hookId: 7 }],
  );
});

void test('merge request events off a synced hook are updated', () => {
  assert.deepEqual(
    decideHookActions({
      hooks: [hook(7, { mergeRequestsEvents: false })],
      url: URL_,
      synced: true,
    }),
    [{ kind: 'update', hookId: 7 }],
  );
});

void test('SSL verification off a synced hook is updated', () => {
  assert.deepEqual(
    decideHookActions({
      hooks: [hook(7, { enableSslVerification: false })],
      url: URL_,
      synced: true,
    }),
    [{ kind: 'update', hookId: 7 }],
  );
});

void test('keeps the lowest id and deletes the other Mira hooks', () => {
  assert.deepEqual(
    decideHookActions({ hooks: [hook(9), hook(4), hook(6)], url: URL_, synced: true }),
    [
      { kind: 'delete', hookId: 6 },
      { kind: 'delete', hookId: 9 },
    ],
  );
});

void test('an unsynced keeper is updated and the duplicates are deleted', () => {
  assert.deepEqual(
    decideHookActions({ hooks: [hook(9), hook(4), hook(6)], url: URL_, synced: false }),
    [
      { kind: 'update', hookId: 4 },
      { kind: 'delete', hookId: 6 },
      { kind: 'delete', hookId: 9 },
    ],
  );
});

void test('a trailing slash makes the URL foreign', () => {
  assert.deepEqual(
    decideHookActions({ hooks: [hook(1, { url: `${URL_}/` })], url: URL_, synced: true }),
    [{ kind: 'create' }],
  );
});

void test('does not mutate the input hooks', () => {
  const hooks = [hook(9), hook(4), hook(6)];
  const before = hooks.map((item) => ({ ...item }));
  decideHookActions({ hooks, url: URL_, synced: false });
  assert.deepEqual(hooks, before);
});
