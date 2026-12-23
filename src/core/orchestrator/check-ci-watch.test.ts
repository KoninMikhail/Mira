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
import { createQueuedReview } from './create-queued-review.ts';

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
    async forMr() {
      return scheduled;
    },
    async schedule(watch) {
      scheduled.push(watch);
    },
    async cancelWait() {
      calls.push('cancel');
    },
    async wake() {
      calls.push('wake');
    },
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
      async waitForConflict(origin) {
        calls.push(`conflict:${origin.headSha}`);
      },
      async clearConflict(origin) {
        calls.push(`clear:${origin.headSha}`);
      },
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

void test('resolution follows the new head with push disabled, then waits for required CI', async () => {
  const { deps, ciReader, calls, scheduled, harness } = setup();
  const run = createQueuedReview(deps);
  ciReader.snapshot.hasConflicts = true;
  ciReader.snapshot.ciUnavailable = true;
  await run({ ...job, trigger: 'open', enqueuedAt: deps.clock.now().toISOString() });
  const initial = scheduled[0];
  assert.ok(initial && initial.kind === 'wait');
  assert.equal(initial.job.conflictSha, job.headSha);
  assert.deepEqual(calls, [`conflict:${job.headSha}`]);
  harness.clock.advance(60 * 60_000);
  const resume = async () => {
    const watch = scheduled.at(-1);
    assert.ok(watch);
    await checkCiWatch(deps, { watch, lease: 'resume' });
  };
  ciReader.snapshot = {
    ...open,
    headSha: 'resolved',
    mergeStatus: 'checking',
    pipelineStatus: 'running',
  };
  await resume();
  assert.equal(scheduled.at(-1)?.job.headSha, 'resolved');
  await resume();
  ciReader.snapshot.mergeStatus = 'mergeable';
  delete ciReader.snapshot.headSha;
  await resume();
  ciReader.snapshot.headSha = 'resolved';
  ciReader.fail = new Error('transient');
  await resume();
  assert.equal(
    calls.some((item) => item.startsWith('clear:')),
    false,
  );
  assert.equal(calls.includes('dispatch'), false);
  ciReader.fail = undefined;
  ciReader.snapshot.mergeStatus = 'ci_still_running';
  await resume();
  assert.deepEqual(calls.slice(-3), [
    `clear:${job.headSha}`,
    'wait',
    `again:${String(CI_RETRY_MS)}`,
  ]);
  const pending = scheduled.at(-1);
  assert.ok(pending && pending.kind === 'wait');
  assert.equal(pending.job.enqueuedAt, harness.clock.now().toISOString());
  assert.equal(pending.job.conflictSha, undefined);
  ciReader.snapshot.pipelineStatus = 'success';
  ciReader.snapshot.mergeStatus = 'mergeable';
  await resume();
  assert.deepEqual(calls.slice(-3), ['green', 'dispatch', 'done']);
  assert.equal(calls.filter((call) => call === 'dispatch').length, 1);
});

void test('queued @mira review takes over the conflict wait on the latest head', async () => {
  const { deps, ciReader, calls, harness } = setup(true);
  harness.translator.setText('ru', 'publisher', 'readiness.start', 'starting');
  const run = createQueuedReview(deps);
  const target = { ...job, enqueuedAt: deps.clock.now().toISOString() };
  ciReader.snapshot.mergeStatus = 'conflict';
  await run({ ...target, trigger: 'open' });
  ciReader.snapshot.headSha = 'another';
  await run({ ...target, trigger: 'push', headSha: 'another' });
  assert.deepEqual(calls, [`conflict:${job.headSha}`, 'wake']);
  ciReader.snapshot.pipelineStatus = 'running';
  await run({ ...target, trigger: 'chatops' });
  assert.equal(ciReader.requested.at(-1)?.sha, 'another');
  assert.deepEqual(calls, [
    `conflict:${job.headSha}`,
    'wake',
    'cancel',
    `clear:${job.headSha}`,
    'starting',
    'dispatch',
  ]);
});

void test('an automatic push wakes a pending ChatOps retry without replacing it', async () => {
  const { deps, ciReader, calls, scheduled } = setup(true);
  const enqueuedAt = deps.clock.now().toISOString();
  const request = { ...job, trigger: 'chatops' as const, enqueuedAt, ackNoteId: 42 };
  scheduled.push({ kind: 'wait', job: request });
  ciReader.snapshot.headSha = 'new';
  ciReader.snapshot.pipelineStatus = 'running';
  await createQueuedReview(deps)({ ...job, trigger: 'push', enqueuedAt, headSha: 'new' });
  assert.deepEqual(calls, ['wake']);
  assert.deepEqual(scheduled, [{ kind: 'wait', job: request }]);
});

void test('a long conflict on the same head does not consume the CI wait budget', async () => {
  const { deps, ciReader, calls, scheduled, harness } = setup();
  const enqueuedAt = deps.clock.now().toISOString();
  harness.clock.advance(60 * 60_000);
  ciReader.snapshot.pipelineStatus = 'running';
  await checkCiWatch(deps, {
    lease: 'lease',
    watch: {
      kind: 'wait',
      job: { ...job, trigger: 'open', conflictSha: job.headSha, enqueuedAt },
    },
  });
  assert.deepEqual(calls, [`clear:${job.headSha}`, 'wait', `again:${String(CI_RETRY_MS)}`]);
  assert.deepEqual(scheduled, [
    {
      kind: 'wait',
      job: { ...job, trigger: 'open', enqueuedAt: deps.clock.now().toISOString() },
    },
  ]);
});

void test('same-head conflict resolution resumes even if deleting a temporary note fails', async () => {
  const { deps, ciReader, calls } = setup();
  deps.publisher.clearConflict = async () => {
    throw new Error('GitLab 403');
  };
  ciReader.snapshot.pipelineStatus = 'success';
  await checkCiWatch(deps, {
    lease: 'lease',
    watch: {
      kind: 'wait',
      job: {
        ...job,
        trigger: 'open',
        conflictSha: job.headSha,
        enqueuedAt: deps.clock.now().toISOString(),
      },
    },
  });
  assert.deepEqual(calls, ['green', 'dispatch', 'done']);
});

void test('completed reviews stay on the status-only path even if a conflict appears', async () => {
  const { deps, ciReader, calls, scheduled } = setup();
  scheduled.push(review.watch);
  ciReader.snapshot.mergeStatus = 'conflict';
  await createQueuedReview(deps)({
    ...job,
    trigger: 'open',
    enqueuedAt: deps.clock.now().toISOString(),
  });
  assert.deepEqual(calls, ['wake']);
  await checkCiWatch(deps, review);
  assert.ok(!calls.includes('dispatch'));
  assert.ok(!calls.includes(`conflict:${job.headSha}`));
});

void test('a closed conflict wait retires without cleanup or dispatch', async () => {
  const { deps, ciReader, calls } = setup();
  ciReader.snapshot.state = 'merged';
  await checkCiWatch(deps, {
    lease: 'lease',
    watch: {
      kind: 'wait',
      job: {
        ...job,
        trigger: 'open',
        conflictSha: job.headSha,
        enqueuedAt: deps.clock.now().toISOString(),
      },
    },
  });
  assert.deepEqual(calls, ['done']);
});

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
