import assert from 'node:assert/strict';
import { test } from 'node:test';

/**
 * Unit tests for the review pipeline: prepare (policy, CI, seen, presence ack)
 * then dispatch. No checkout, engine, publish of a review result, or record.
 */
import type { ReviewResult } from '../../contracts/worker/index.ts';
import type {
  ReviewDispatch,
  ReviewDispatchInput,
  ReviewDispatchOutcome,
} from '../dispatch/index.ts';
import { recordingLogger, type RecordedLog } from '../dispatch/recording-logger.ts';
import type { ReviewJob } from '../domain/index.ts';
import { defaultProjectPolicy, type ProjectPolicy } from '../policy/index.ts';
import {
  FakeClock,
  FakeTranslator,
  FakeVcsCiReader,
  InMemoryStateStore,
} from '../ports/fakes/index.ts';
import type { PublishInput, Publisher, ReviewKey } from '../ports/index.ts';
import { PRESENCE_ACK_NOTE } from '../presence/index.ts';
import { createReviewPipeline, type PipelineHooks } from './pipeline.ts';

const job: ReviewJob = {
  projectId: 'group/app',
  mrIid: 7,
  headSha: 'sha-a',
  trigger: 'manual',
  enqueuedAt: '2026-01-01T00:00:00.000Z',
};

class CapturingPublisher implements Publisher {
  readonly published: PublishInput[] = [];
  publish(input: PublishInput): Promise<void> {
    this.published.push(input);
    return Promise.resolve();
  }
}

const translator = new FakeTranslator();

const sampleResult: ReviewResult = {
  verdict: 'risks',
  summary: 'found things',
  findings: [
    { severity: 'major', category: 'bug', filePath: 'src/app.ts', message: 'off by one' },
    { severity: 'minor', category: 'style', filePath: 'src/app.ts', message: 'spacing' },
  ],
};

function key(promptVersion: string): ReviewKey {
  return {
    projectId: 'group/app',
    mrIid: 7,
    headSha: 'sha-a',
    promptVersion,
    partitionVersion: 'single.v1',
  };
}

function recordingDispatch(outcome: ReviewDispatchOutcome | Error = 'dispatched') {
  const calls: ReviewDispatchInput[] = [];
  const dispatch: ReviewDispatch = (input) => {
    calls.push(input);
    return outcome instanceof Error
      ? Promise.reject(outcome)
      : Promise.resolve(outcome);
  };
  return { dispatch, calls };
}

function logged(
  entries: readonly RecordedLog[],
  level: RecordedLog['level'],
  message: string,
): RecordedLog[] {
  return entries.filter((entry) => entry.level === level && entry.message === message);
}

function openPipeline(input: {
  dispatch: ReviewDispatch;
  store?: InMemoryStateStore;
  publisher?: CapturingPublisher;
  logger?: ReturnType<typeof recordingLogger>;
  clock?: FakeClock;
  resolvePolicy?: (projectId: string) => ProjectPolicy;
  ciReader?: FakeVcsCiReader;
  onWaiting?: (waitingJob: ReviewJob) => void;
  onCiMayChange?: (changedJob: ReviewJob) => void;
  pickPresenceSummary?: (kind: string, description: string) => string;
  hooks?: PipelineHooks;
  diffRefsWaitMs?: number;
  lines?: FakeTranslator;
}) {
  const store = input.store ?? new InMemoryStateStore();
  const publisher = input.publisher ?? new CapturingPublisher();
  const logger = input.logger ?? recordingLogger();
  const handle = createReviewPipeline({
    translator: input.lines ?? translator,
    resolvePolicy: input.resolvePolicy ?? (() => defaultProjectPolicy),
    publisher,
    store,
    logger,
    clock: input.clock ?? new FakeClock(),
    promptVersion: 'review.v1',
    partitionVersion: 'single.v1',
    dispatch: input.dispatch,
    ...(input.ciReader
      ? { ciReader: input.ciReader }
      : {}),
    ...(input.onWaiting
      ? { onWaiting: input.onWaiting }
      : {}),
    ...(input.onCiMayChange
      ? { onCiMayChange: input.onCiMayChange }
      : {}),
    ...(input.pickPresenceSummary
      ? { pickPresenceSummary: input.pickPresenceSummary }
      : {}),
    ...(input.hooks
      ? { hooks: input.hooks }
      : {}),
    ...(input.diffRefsWaitMs !== undefined
      ? { diffRefsWaitMs: input.diffRefsWaitMs }
      : {}),
  });
  return { handle, store, publisher, logger };
}

void test('pipeline: dispatches a manual review without publishing or recording', async () => {
  const store = new InMemoryStateStore();
  const publisher = new CapturingPublisher();
  const { dispatch, calls } = recordingDispatch();
  const logger = recordingLogger();
  const policy = defaultProjectPolicy;
  let starts = 0;
  const { handle } = openPipeline({
    dispatch,
    store,
    publisher,
    logger,
    resolvePolicy: () => policy,
    hooks: {
      onReviewStart: () => {
        starts += 1;
      },
    },
  });

  await handle(job);

  assert.deepEqual(calls, [{ job, policy, reviewKey: key('review.v1'), ci: undefined }]);
  assert.deepEqual(publisher.published, []);
  assert.equal(await store.seen(key('review.v1')), false);
  assert.equal(starts, 1);
  const dispatched = logged(logger.entries, 'info', 'review.dispatched');
  assert.equal(dispatched.length, 1);
  assert.equal(dispatched[0]?.fields['outcome'], 'dispatched');
  assert.equal(dispatched[0]?.fields['prompt_version'], 'review.v1');
});

void test('pipeline: second automatic run on the same key is skipped', async () => {
  const store = new InMemoryStateStore();
  await store.record(key('review.v1'), sampleResult);
  const publisher = new CapturingPublisher();
  const { dispatch, calls } = recordingDispatch();
  const logger = recordingLogger();
  const { handle } = openPipeline({
    dispatch,
    store,
    publisher,
    logger,
  });

  await handle({ ...job, trigger: 'open' });

  assert.deepEqual(calls, []);
  assert.deepEqual(publisher.published, []);
  assert.equal(logged(logger.entries, 'info', 'review.skip.seen').length, 1);
});

void test('pipeline: @mira review re-runs an already seen SHA', async () => {
  const store = new InMemoryStateStore();
  await store.record(key('review.v1'), sampleResult);
  const publisher = new CapturingPublisher();
  const { dispatch, calls } = recordingDispatch();
  const lines = new FakeTranslator().setList('ru', 'presence', 'rereview', ['ещё раз']);
  const { handle } = openPipeline({
    dispatch,
    store,
    publisher,
    lines,
  });

  await handle({ ...job, trigger: 'chatops' });

  assert.equal(calls.length, 1);
  assert.equal(publisher.published.length, 1);
  assert.deepEqual(publisher.published[0]?.result.degradations, [
    PRESENCE_ACK_NOTE,
    'presence-kind:rereview',
  ]);
  assert.equal(publisher.published[0]?.freshSummary, true);
});

void test('pipeline: queued @mira review follows the MR and loads CI for the new head', async () => {
  const ciReader = new FakeVcsCiReader();
  ciReader.snapshot = {
    state: 'opened',
    headSha: 'sha-b',
    description: '',
    jobs: [],
    pipelineStatus: 'success',
  };
  const { dispatch, calls } = recordingDispatch();
  const { handle } = openPipeline({ dispatch, ciReader });
  const request = { ...job, trigger: 'chatops' as const, ackNoteId: 7, discussionId: 'thread' };
  await handle(request);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0]?.job, { ...request, headSha: 'sha-b' });
  assert.deepEqual(calls[0]?.reviewKey, { ...key('review.v1'), headSha: 'sha-b' });
  assert.equal(ciReader.requested.at(-1)?.sha, 'sha-b');
  assert.equal(calls[0]?.ci?.status, 'green');
});

void test('pipeline: a push during ChatOps dispatch retries with fresh CI and the same request', async () => {
  const ciReader = new FakeVcsCiReader();
  ciReader.snapshot = {
    state: 'opened',
    headSha: job.headSha,
    description: '',
    jobs: [],
    pipelineStatus: 'success',
  };
  const waiting: ReviewJob[] = [];
  const calls: ReviewDispatchInput[] = [];
  const { handle } = openPipeline({
    ciReader,
    dispatch: async (input) => {
      calls.push(input);
      if (calls.length === 1) {
        ciReader.snapshot.headSha = 'sha-b';
        ciReader.snapshot.pipelineStatus = 'running';
        return 'stale-head';
      }
      return 'dispatched';
    },
    onWaiting: (retry) => waiting.push(retry),
  });
  const request = { ...job, trigger: 'chatops' as const, ackNoteId: 7 };
  await handle(request);
  const retry = waiting.shift();
  assert.ok(retry);
  await handle(retry);
  assert.deepEqual(
    calls.map(({ job: target }) => target),
    [request, { ...request, headSha: 'sha-b' }],
  );
  assert.equal(calls[0]?.ci?.status, 'green');
  assert.equal(calls[1]?.ci, undefined);
  assert.deepEqual(waiting, []);
});

void test('pipeline: rapid pushes defer ChatOps without resetting the dispatch deadline', async () => {
  const ciReader = new FakeVcsCiReader();
  ciReader.getPresenceSnapshot = async (_project, _iid, sha) => ({
    state: 'opened',
    headSha: `${sha}+`,
    description: '',
    jobs: [],
  });
  const clock = new FakeClock(new Date(job.enqueuedAt));
  const waiting: ReviewJob[] = [];
  const { dispatch, calls } = recordingDispatch();
  const { handle } = openPipeline({
    dispatch,
    ciReader,
    clock,
    diffRefsWaitMs: 60_000,
    onWaiting: (retry) => waiting.push(retry),
  });
  const request = { ...job, trigger: 'chatops' as const, ackNoteId: 7 };
  clock.advance(30_000);
  await handle(request);
  const retry = waiting.shift();
  assert.ok(retry);
  assert.deepEqual(retry, { ...request, headSha: 'sha-a++' });
  clock.advance(30_001);
  await handle(retry);
  assert.deepEqual(waiting, []);
  assert.deepEqual(calls, []);
});

void test('pipeline: a closed or merged MR skips automatic review', async () => {
  const ciReader = new FakeVcsCiReader();
  const { dispatch, calls } = recordingDispatch();
  const waiting: ReviewJob[] = [];
  const { handle } = openPipeline({
    dispatch,
    ciReader,
    onWaiting: (retry) => waiting.push(retry),
  });
  for (const state of ['closed', 'merged']) {
    ciReader.snapshot = { state, headSha: 'sha-b', description: '', jobs: [] };
    await handle({ ...job, trigger: 'open' });
  }
  assert.deepEqual(calls, []);
  assert.deepEqual(waiting, []);
});

void test('pipeline: @mira review still runs on a closed or merged MR', async () => {
  const ciReader = new FakeVcsCiReader();
  const { dispatch, calls } = recordingDispatch();
  const waiting: ReviewJob[] = [];
  const { handle } = openPipeline({
    dispatch,
    ciReader,
    onWaiting: (retry) => waiting.push(retry),
  });
  for (const state of ['closed', 'merged'] as const) {
    ciReader.snapshot = {
      state,
      headSha: job.headSha,
      description: '',
      jobs: [],
      pipelineStatus: 'success',
    };
    const request = { ...job, trigger: 'chatops' as const, ackNoteId: 7 };
    await handle(request);
    assert.deepEqual(calls.at(-1)?.job, request);
  }
  assert.equal(calls.length, 2);
  assert.deepEqual(waiting, []);
});

void test('pipeline: @mira review on a closed MR follows the current head', async () => {
  const ciReader = new FakeVcsCiReader();
  ciReader.snapshot = {
    state: 'closed',
    headSha: 'sha-b',
    description: '',
    jobs: [],
    pipelineStatus: 'success',
  };
  const { dispatch, calls } = recordingDispatch();
  const { handle } = openPipeline({ dispatch, ciReader });
  const request = { ...job, trigger: 'chatops' as const, ackNoteId: 7 };
  await handle(request);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0]?.job, { ...request, headSha: 'sha-b' });
});

void test('pipeline: waits on required CI without dispatching or recording', async () => {
  const store = new InMemoryStateStore();
  const publisher = new CapturingPublisher();
  const { dispatch, calls } = recordingDispatch();
  const ci = new FakeVcsCiReader();
  ci.snapshot = {
    description: 'See the MR notes',
    jobs: [{ id: 1, name: 'test', status: 'running', when: 'on_success', allowFailure: false }],
  };
  const waiting: ReviewJob[] = [];
  const { handle } = openPipeline({
    dispatch,
    store,
    publisher,
    ciReader: ci,
    onWaiting: (waitingJob) => {
      waiting.push(waitingJob);
    },
    pickPresenceSummary: (kind) => `presence:${kind}`,
  });

  await handle({ ...job, trigger: 'open' });

  assert.deepEqual(calls, []);
  assert.equal(waiting.length, 1);
  assert.equal(publisher.published.length, 1);
  assert.equal(publisher.published[0]?.result.summary, 'presence:wait');
  assert.deepEqual(publisher.published[0]?.result.degradations, [
    PRESENCE_ACK_NOTE,
    'presence-kind:wait',
  ]);
  assert.equal(await store.seen(key('review.v1')), false);
});

void test('pipeline: green required CI posts the start ack and dispatches with CI', async () => {
  const publisher = new CapturingPublisher();
  const { dispatch, calls } = recordingDispatch();
  const ci = new FakeVcsCiReader();
  ci.snapshot = {
    description: 'pipeline is green',
    jobs: [
      { id: 1, name: 'test', status: 'success', when: 'on_success', allowFailure: false },
      { id: 2, name: 'deploy', status: 'manual', when: 'manual', allowFailure: true },
    ],
  };
  const { handle } = openPipeline({
    dispatch,
    publisher,
    ciReader: ci,
    pickPresenceSummary: (kind, description) => `${kind}|${description}`,
  });

  await handle({ ...job, trigger: 'open' });

  assert.equal(publisher.published.length, 1);
  assert.equal(publisher.published[0]?.result.summary, 'green|pipeline is green');
  assert.deepEqual(calls[0]?.ci, { status: 'green', failures: [] });
  assert.equal(calls[0]?.reviewKey.promptVersion, 'review.v1+ci.green');
});

void test('pipeline: red CI dispatches; a manual trigger skips the wait', async () => {
  const publisher = new CapturingPublisher();
  const { dispatch, calls } = recordingDispatch();
  const ci = new FakeVcsCiReader();
  ci.snapshot = {
    description: '',
    jobs: [{ id: 10, name: 'test', status: 'failed', when: 'on_success', allowFailure: false }],
  };
  ci.traces.set(10, 'FAIL src/app.ts: AssertionError: expected 2');
  const released: ReviewJob[] = [];
  const { handle } = openPipeline({
    dispatch,
    publisher,
    ciReader: ci,
    onCiMayChange: (changedJob) => {
      released.push(changedJob);
    },
    pickPresenceSummary: (kind) => kind,
  });

  await handle({ ...job, trigger: 'open' });

  assert.equal(publisher.published[0]?.result.summary, 'red');
  assert.equal(calls[0]?.ci?.status, 'red');
  assert.equal(calls[0]?.ci?.failures[0]?.jobName, 'test');
  assert.match(calls[0]?.ci?.failures[0]?.excerpt ?? '', /AssertionError/);
  assert.equal(released.length, 1);
  assert.equal(calls[0]?.reviewKey.promptVersion, 'review.v1+ci.red');

  const skipped = new CapturingPublisher();
  const manual = recordingDispatch();
  const { handle: skipHandle } = openPipeline({
    dispatch: manual.dispatch,
    publisher: skipped,
    ciReader: ci,
    pickPresenceSummary: (kind) => kind,
  });
  await skipHandle(job);
  assert.deepEqual(skipped.published, []);
  assert.deepEqual(manual.calls[0]?.ci, calls[0]?.ci);
  assert.equal(manual.calls[0]?.reviewKey.promptVersion, 'review.v1');
  ci.snapshot.jobs[0]!.status = 'running';
  await skipHandle({ ...job, trigger: 'chatops' });
  assert.equal(manual.calls.length, 2);
  assert.equal(manual.calls[1]?.ci, undefined);
});

void test('pipeline: CI reader errors degrade to an immediate dispatch', async () => {
  const publisher = new CapturingPublisher();
  const { dispatch, calls } = recordingDispatch();
  const logger = recordingLogger();
  const ci = new FakeVcsCiReader();
  ci.fail = new Error('gitlab 500');
  const { handle } = openPipeline({
    dispatch,
    publisher,
    logger,
    ciReader: ci,
  });

  await handle({ ...job, trigger: 'open' });

  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.ci, undefined);
  assert.deepEqual(publisher.published, []);
  assert.equal(logged(logger.entries, 'warn', 'review.ci.error').length, 1);
});

void test('pipeline: red then green on the same SHA is a new dispatch', async () => {
  const publisher = new CapturingPublisher();
  const { dispatch, calls } = recordingDispatch();
  const ci = new FakeVcsCiReader();
  ci.snapshot = {
    description: '',
    jobs: [{ id: 10, name: 'test', status: 'failed', when: 'on_success', allowFailure: false }],
  };
  ci.traces.set(10, 'FAIL boom');
  const released: string[] = [];
  const { handle } = openPipeline({
    dispatch,
    publisher,
    ciReader: ci,
    onCiMayChange: () => {
      released.push('change');
    },
    pickPresenceSummary: (kind) => kind,
  });

  await handle({ ...job, trigger: 'open' });
  ci.snapshot = {
    description: '',
    jobs: [{ id: 10, name: 'test', status: 'success', when: 'on_success', allowFailure: false }],
  };
  await handle({ ...job, trigger: 'open' });

  assert.equal(calls[0]?.reviewKey.promptVersion, 'review.v1+ci.red');
  assert.equal(calls[1]?.reviewKey.promptVersion, 'review.v1+ci.green');
  assert.equal(calls[1]?.ci?.status, 'green');
  assert.equal(publisher.published.filter((item) => item.result.summary === 'green').length, 1);
  assert.equal(released.length, 1);
});

void test('pipeline: second red on the same SHA skips without a new ack', async () => {
  const store = new InMemoryStateStore();
  const publisher = new CapturingPublisher();
  const { dispatch, calls } = recordingDispatch();
  const ci = new FakeVcsCiReader();
  ci.snapshot = {
    description: '',
    jobs: [{ id: 10, name: 'test', status: 'failed', when: 'on_success', allowFailure: false }],
  };
  const released: number[] = [];
  const { handle } = openPipeline({
    dispatch,
    store,
    publisher,
    ciReader: ci,
    onCiMayChange: () => {
      released.push(1);
    },
    pickPresenceSummary: (kind) => kind,
  });

  await handle({ ...job, trigger: 'open' });
  const reviewKey = calls[0]?.reviewKey;
  assert.ok(reviewKey);
  await store.record(reviewKey, sampleResult);
  await handle({ ...job, trigger: 'open' });

  assert.equal(calls.length, 1);
  assert.equal(publisher.published.length, 1);
  assert.equal(released.length, 2);
});

void test('pipeline: missing diff refs re-enqueue while the wait is open', async () => {
  const { dispatch, calls } = recordingDispatch('not-ready');
  const logger = recordingLogger();
  const clock = new FakeClock(new Date(job.enqueuedAt));
  const waiting: ReviewJob[] = [];
  let starts = 0;
  const { handle } = openPipeline({
    dispatch,
    logger,
    clock,
    onWaiting: (waitingJob) => {
      waiting.push(waitingJob);
    },
    hooks: {
      onReviewStart: () => {
        starts += 1;
      },
    },
  });

  await handle(job);

  assert.equal(calls.length, 1);
  assert.deepEqual(waiting, [job]);
  assert.equal(starts, 0);
  assert.equal(logged(logger.entries, 'info', 'review.dispatch.waiting').length, 1);
});

void test('pipeline: missing diff refs are dropped after the wait', async () => {
  const { dispatch } = recordingDispatch('not-ready');
  const logger = recordingLogger();
  const clock = new FakeClock(new Date(job.enqueuedAt));
  clock.advance(60_001);
  const waiting: ReviewJob[] = [];
  const { handle } = openPipeline({
    dispatch,
    logger,
    clock,
    diffRefsWaitMs: 60_000,
    onWaiting: (waitingJob) => {
      waiting.push(waitingJob);
    },
  });

  await handle(job);

  assert.deepEqual(waiting, []);
  const gaveUp = logged(logger.entries, 'warn', 'review.dispatch.gave_up');
  assert.equal(gaveUp.length, 1);
  assert.equal(gaveUp[0]?.fields['waited_ms'], 60001);
});

void test('pipeline: a duplicate dispatch does not count a review start', async () => {
  const { dispatch } = recordingDispatch('duplicate');
  const logger = recordingLogger();
  let starts = 0;
  const { handle } = openPipeline({
    dispatch,
    logger,
    hooks: {
      onReviewStart: () => {
        starts += 1;
      },
    },
  });

  await handle(job);

  assert.equal(starts, 0);
  const dispatched = logged(logger.entries, 'info', 'review.dispatched');
  assert.equal(dispatched.length, 1);
  assert.equal(dispatched[0]?.fields['outcome'], 'duplicate');
});

void test('pipeline: a dead command bus does not throw or count a review start', async () => {
  const { dispatch } = recordingDispatch('bus-unavailable');
  const logger = recordingLogger();
  let starts = 0;
  const { handle } = openPipeline({
    dispatch,
    logger,
    hooks: {
      onReviewStart: () => {
        starts += 1;
      },
    },
  });

  await handle(job);

  assert.equal(starts, 0);
  assert.equal(logged(logger.entries, 'warn', 'review.dispatch_bus_failed').length, 1);
});

void test('pipeline: dispatcher errors propagate', async () => {
  const { dispatch } = recordingDispatch(new Error('boom'));
  const { handle } = openPipeline({ dispatch });

  await assert.rejects(handle(job), /boom/);
});
