/** Durable waits, publication-time checks and worker-free refreshes. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sampleReviewCommand, sampleReviewResult } from '../../contracts/worker/fixtures.ts';
import { CI_RETRY_MS, readiness } from '../ci/index.ts';
import { resultHarness } from '../dispatch/result-harness.ts';
import { defaultProjectPolicy } from '../policy/index.ts';
import { FakeVcsCiReader } from '../ports/fakes/index.ts';
import type { CiClaim, CiWatch, CiWatchStore } from '../ports/index.ts';
import { checkCiWatch } from './check-ci-watch.ts';

const job = { projectId: 'group/app', mrIid: 42, headSha: 'a'.repeat(40) };
const reviewed = { ...job, timedOut: false, reviewedAt: '2026-12-24', verdict: 'ok' as const };
const open = {
  description: '',
  state: 'opened',
  headSha: job.headSha,
  mergeStatus: 'mergeable',
  jobs: [],
};
const review: CiClaim = { lease: 'lease', watch: { kind: 'review', job: reviewed } };

function setup(push = false) {
  const ciReader = new FakeVcsCiReader();
  ciReader.snapshot = { ...open };
  const calls: string[] = [];
  const scheduled: CiWatch[] = [];
  const watches: CiWatchStore = {
    async schedule(watch) {
      scheduled.push(watch);
    },
    async cancelWait() {
      calls.push('cancel');
    },
    async wake() {},
    async claim() {
      throw new Error('test supplies the claim directly');
    },
    async finish(_claim, next) {
      if (next)
        scheduled.push(next.watch);
      calls.push(next
        ? `again:${String(next.delayMs)}`
        : 'done');
    },
  };
  const harness = resultHarness({ watches, ciReader });
  const deps: Parameters<typeof checkCiWatch>[0] = {
    ...harness.deps,
    watches,
    ciReader,
    promptVersion: 'v1',
    partitionVersion: 'v1',
    resolvePolicy: () => ({
      ...defaultProjectPolicy,
      reviewOn: { ...defaultProjectPolicy.reviewOn, push },
    }),
    pickPresenceSummary: (kind) => kind,
    publisher: {
      async publish(input) {
        calls.push(input.result.summary);
      },
      async refresh(_job, status) {
        calls.push(`refresh:${status.ci}`);
      },
      async outdated(_job, remind) {
        calls.push(remind
          ? 'remind'
          : 'stale');
      },
    },
    dispatch: async () => {
      calls.push('dispatch');
      return 'dispatched';
    },
  };
  return { deps, ciReader, calls, scheduled, harness };
}

void test('a restored wait keeps its initial deadline and resumes on fresh required results', async () => {
  const { deps, ciReader, calls, scheduled } = setup();
  const wait: CiClaim = {
    lease: 'lease',
    watch: {
      kind: 'wait',
      job: {
        ...job,
        trigger: 'open',
        enqueuedAt: deps.clock.now().toISOString(),
      },
    },
  };
  ciReader.snapshot.pipelineStatus = 'running';
  await checkCiWatch(deps, wait);
  assert.deepEqual(scheduled, [wait.watch]);
  ciReader.snapshot.pipelineStatus = 'success';
  await checkCiWatch(deps, wait);
  assert.deepEqual(calls, ['wait', `again:${String(CI_RETRY_MS)}`, 'green', 'dispatch', 'done']);
});

void test('fixup during the initial wait follows the new head without dispatching the old one', async () => {
  const { deps, ciReader, calls, scheduled } = setup();
  ciReader.snapshot.headSha = 'new';
  await checkCiWatch(deps, {
    lease: 'lease',
    watch: {
      kind: 'wait',
      job: {
        ...job,
        trigger: 'open',
        enqueuedAt: deps.clock.now().toISOString(),
      },
    },
  });
  assert.deepEqual(calls, ['again:0']);
  assert.equal(scheduled[0]?.job.headSha, 'new');
});

void test('refresh never invokes the model, including red to green and duplicate hooks', async () => {
  const { deps, ciReader, calls, scheduled } = setup();
  ciReader.snapshot.pipelineStatus = 'failed';
  await checkCiWatch(deps, review);
  const saved = scheduled[0];
  assert.ok(saved);
  await checkCiWatch(deps, { ...review, watch: saved });
  ciReader.snapshot.pipelineStatus = 'success';
  await checkCiWatch(deps, { ...review, watch: saved });
  assert.deepEqual(
    calls.filter((call) => !call.startsWith('again:')),
    ['refresh:red', 'refresh:green'],
  );
});

void test('push hints are only for open reviewed MRs without auto push', async () => {
  for (const [state, push, expected] of [
    ['opened', false, ['remind', 'done']],
    ['opened', true, ['stale', 'done']],
    ['closed', false, ['done']],
    ['merged', false, ['done']],
  ] as const) {
    const { deps, ciReader, calls } = setup(push);
    ciReader.snapshot = { ...open, state, headSha: 'new' };
    await checkCiWatch(deps, review);
    assert.deepEqual(calls, expected);
  }
});

void test('publication reads fresh conflicts and persists a watch, not a new review', async () => {
  const { harness, ciReader, scheduled } = setup();
  ciReader.snapshot.hasConflicts = true;
  const command = sampleReviewCommand();
  await harness.ledger.insert(command, { trigger: 'open' }, harness.clock.now());
  const result = {
    ...sampleReviewResult(),
    commandId: command.commandId,
    attempt: command.attempt,
  };
  assert.equal(await harness.handler.handle(result), 'published');
  assert.deepEqual(harness.publisher.published[0]?.readiness, readiness(ciReader.snapshot));
  assert.equal(scheduled[0]?.kind, 'review');
  assert.equal(await harness.handler.handle(result), 'duplicate');
  assert.equal(scheduled.length, 1);
});
