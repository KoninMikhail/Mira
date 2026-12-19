/** The reconcile loop stops when the abort signal fires, including mid-pass. */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { CoreLogger } from '../dispatch/index.ts';
import type { ProjectHook, ProjectHookAdmin } from '../ports/index.ts';
import { MembershipCache } from './membership.ts';
import { recordingLogger } from './recording-logger.ts';
import { runHookReconciler } from './run-reconcile.ts';
import type { ReconcileDeps } from './types.ts';

const SPEC = { url: 'https://mira.example.com/webhook', token: 'secret' };

function admin(listProjects: ProjectHookAdmin['listProjects']): ProjectHookAdmin {
  return {
    listProjects,
    listHooks(): Promise<ProjectHook[]> {
      return Promise.resolve([]);
    },
    createHook(): Promise<void> {
      return Promise.resolve();
    },
    updateHook(): Promise<void> {
      return Promise.resolve();
    },
    deleteHook(): Promise<void> {
      return Promise.resolve();
    },
  };
}

function deps(
  hookAdmin: ProjectHookAdmin,
  signal: AbortSignal,
  logger: CoreLogger,
): ReconcileDeps & { intervalMs: number; signal: AbortSignal } {
  return {
    admin: hookAdmin,
    spec: SPEC,
    membership: new MembershipCache(),
    state: { synced: new Set() },
    logger,
    intervalMs: 60_000,
    signal,
  };
}

void test(
  'aborts during the maintainer listing and does not wait for the interval',
  { timeout: 2_000 },
  async () => {
    const controller = new AbortController();
    let calls = 0;
    const hookAdmin = admin(() => {
      calls += 1;
      if (calls === 2)
        controller.abort();
      return Promise.resolve([]);
    });

    await runHookReconciler(deps(hookAdmin, controller.signal, recordingLogger().logger));

    assert.equal(calls, 2);
  },
);

void test('an already aborted signal does not list projects', async () => {
  const controller = new AbortController();
  controller.abort();
  let calls = 0;
  const hookAdmin = admin(() => {
    calls += 1;
    return Promise.resolve([]);
  });

  await runHookReconciler(deps(hookAdmin, controller.signal, recordingLogger().logger));

  assert.equal(calls, 0);
});

void test(
  'a non-Error listing failure stays inside the pass and the loop still stops',
  { timeout: 2_000 },
  async () => {
    const controller = new AbortController();
    setImmediate(() => {
      controller.abort();
    });
    const recorded = recordingLogger();
    const hookAdmin = admin(() => Promise.reject('gitlab down'));

    await runHookReconciler(deps(hookAdmin, controller.signal, recorded.logger));

    const failed = recorded.lines.filter((entry) => entry[1] === 'hooks.reconcile.list_failed');
    assert.equal(failed.length, 1);
    assert.equal(failed[0]?.[0], 'warn');
    assert.equal(failed[0]?.[2]?.['error'], 'gitlab down');
    assert.equal(
      recorded.lines.some((entry) => entry[1] === 'hooks.reconcile.failed'),
      false,
    );
  },
);
