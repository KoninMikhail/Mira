/** One reconcile pass: membership, synced-set reset, and per-project isolation. */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  MAINTAINER_ACCESS,
  type HookSpec,
  type ProjectHook,
  type ProjectHookAdmin,
  type ProjectRef,
} from '../ports/index.ts';
import { MembershipCache } from './membership.ts';
import { reconcileOnce, type ReconcileCounts } from './reconcile.ts';
import { recordingLogger } from './recording-logger.ts';

type LogLine = ReturnType<typeof recordingLogger>['lines'][number];

const URL_ = 'https://mira.example.com/webhook';
const SPEC: HookSpec = { url: URL_, token: 'hook-secret' };

class FakeAdmin implements ProjectHookAdmin {
  guests: ProjectRef[] = [];
  maintained: ProjectRef[] = [];
  hooks = new Map<number, ProjectHook[]>();
  failHooksFor = new Set<number>();
  failListing = false;
  calls: string[] = [];

  async listProjects(min: number): Promise<ProjectRef[]> {
    this.calls.push(`list:${String(min)}`);
    if (this.failListing)
      throw new Error('gitlab down');
    return min >= MAINTAINER_ACCESS
      ? this.maintained
      : this.guests;
  }

  async listHooks(projectId: number): Promise<ProjectHook[]> {
    this.calls.push(`hooks:${String(projectId)}`);
    if (this.failHooksFor.has(projectId))
      throw new Error('403 Forbidden');
    return this.hooks.get(projectId) ?? [];
  }

  async createHook(projectId: number): Promise<void> {
    this.calls.push(`create:${String(projectId)}`);
  }

  async updateHook(projectId: number, hookId: number): Promise<void> {
    this.calls.push(`update:${String(projectId)}:${String(hookId)}`);
  }

  async deleteHook(projectId: number, hookId: number): Promise<void> {
    this.calls.push(`delete:${String(projectId)}:${String(hookId)}`);
  }
}

function project(id: number, path: string): ProjectRef {
  return { id, path };
}

function miraHook(id: number): ProjectHook {
  return {
    id,
    url: URL_,
    mergeRequestsEvents: true,
    noteEvents: true,
    pipelineEvents: true,
    pushEvents: false,
    enableSslVerification: true,
  };
}

function line(lines: readonly LogLine[], level: string, message: string): LogLine | undefined {
  return lines.find((entry) => entry[0] === level && entry[1] === message);
}

void test('creates a missing hook and leaves a synced correct hook', async () => {
  const admin = new FakeAdmin();
  const created = project(11, 'group/new');
  const kept = project(22, 'group/old');
  admin.guests = [created, kept];
  admin.maintained = [created, kept];
  admin.hooks.set(22, [miraHook(7)]);
  const synced = new Set<number>([22]);
  const recorded = recordingLogger();

  const counts = await reconcileOnce({
    admin,
    spec: SPEC,
    membership: new MembershipCache(),
    state: { synced },
    logger: recorded.logger,
  });

  assert.equal(admin.calls.includes('create:11'), true);
  assert.equal(
    admin.calls.some((call) => call.startsWith('update:')),
    false,
  );
  assert.deepEqual(counts, {
    projects: 2,
    created: 1,
    updated: 0,
    deleted: 0,
    unchanged: 1,
    failed: 0,
  } satisfies ReconcileCounts);
  assert.equal(synced.has(11), true);
  assert.equal(synced.has(22), true);
  assert.deepEqual(line(recorded.lines, 'info', 'hooks.reconcile')?.[2], counts);
});

void test('updates a correct hook when the project is not synced', async () => {
  const admin = new FakeAdmin();
  admin.maintained = [project(3, 'group/app')];
  admin.hooks.set(3, [miraHook(8)]);
  const synced = new Set<number>();

  const counts = await reconcileOnce({
    admin,
    spec: SPEC,
    membership: new MembershipCache(),
    state: { synced },
    logger: recordingLogger().logger,
  });

  assert.equal(admin.calls.includes('update:3:8'), true);
  assert.equal(counts?.updated, 1);
  assert.equal(synced.has(3), true);
});

void test('one project failure does not stop the next project', async () => {
  const admin = new FakeAdmin();
  admin.maintained = [project(1, 'group/fail'), project(2, 'group/ok')];
  admin.failHooksFor.add(1);
  const recorded = recordingLogger();

  const counts = await reconcileOnce({
    admin,
    spec: SPEC,
    membership: new MembershipCache(),
    state: { synced: new Set() },
    logger: recorded.logger,
  });

  assert.equal(admin.calls.includes('hooks:2'), true);
  assert.equal(admin.calls.includes('create:2'), true);
  assert.equal(counts?.failed, 1);
  assert.deepEqual(line(recorded.lines, 'warn', 'hooks.reconcile.project_failed')?.[2], {
    project: 'group/fail',
    error: '403 Forbidden',
  });
});

void test('a failed listing keeps membership and synced', async () => {
  const admin = new FakeAdmin();
  admin.failListing = true;
  admin.maintained = [project(9, 'x/y')];
  const membership = new MembershipCache();
  membership.replace([project(1, 'a/b')]);
  const synced = new Set<number>([4]);
  const recorded = recordingLogger();

  const counts = await reconcileOnce({
    admin,
    spec: SPEC,
    membership,
    state: { synced },
    logger: recorded.logger,
  });

  assert.equal(counts, undefined);
  assert.equal(membership.isMember('a/b'), true);
  assert.equal(synced.has(4), true);
  assert.equal(
    admin.calls.some((call) => call.startsWith('hooks:')),
    false,
  );
  const failed = line(recorded.lines, 'warn', 'hooks.reconcile.list_failed');
  assert.equal(failed?.[2]?.['error'], 'gitlab down');
});

void test('guest projects stay members when they are not maintained', async () => {
  const admin = new FakeAdmin();
  admin.guests = [project(1, 'a/one'), project(2, 'a/two')];
  admin.maintained = [project(1, 'a/one')];
  const membership = new MembershipCache();

  await reconcileOnce({
    admin,
    spec: SPEC,
    membership,
    state: { synced: new Set() },
    logger: recordingLogger().logger,
  });

  assert.equal(membership.isMember('a/two'), true);
});

void test('synced ids that left the maintainer set are dropped', async () => {
  const admin = new FakeAdmin();
  admin.maintained = [project(1, 'a/one')];
  admin.hooks.set(1, [miraHook(4)]);
  const synced = new Set<number>([1, 5]);

  await reconcileOnce({
    admin,
    spec: SPEC,
    membership: new MembershipCache(),
    state: { synced },
    logger: recordingLogger().logger,
  });

  assert.equal(synced.has(5), false);
  assert.equal(synced.has(1), true);
});

void test('lists guests then maintainers before any hook call', async () => {
  const admin = new FakeAdmin();
  admin.guests = [project(1, 'a/one')];
  admin.maintained = [project(1, 'a/one')];

  await reconcileOnce({
    admin,
    spec: SPEC,
    membership: new MembershipCache(),
    state: { synced: new Set() },
    logger: recordingLogger().logger,
  });

  assert.deepEqual(admin.calls.slice(0, 2), ['list:10', 'list:40']);
  const hooksAt = admin.calls.findIndex((call) => call.startsWith('hooks:'));
  assert.ok(hooksAt > 1);
});
