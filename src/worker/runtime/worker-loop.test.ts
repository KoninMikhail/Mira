import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import { encodeCommand } from '../../contracts/worker/codec.ts';
import {
  sampleDescribeCommand,
  sampleReviewCommand,
  sampleReviewResult,
} from '../../contracts/worker/fixtures.ts';
import type { WorkerResult } from '../../contracts/worker/index.ts';
import { createRecordingLogger, FakeClock } from '../testing/index.ts';
import { InMemoryCommandSource } from './in-memory-command-source.ts';
import { InMemoryResultSink } from './in-memory-result-sink.ts';
import { runWorkerLoop } from './worker-loop.ts';

class StopAfter extends InMemoryResultSink {
  readonly #controller: AbortController;
  readonly #count: number;

  constructor(controller: AbortController, count: number) {
    super();
    this.#controller = controller;
    this.#count = count;
  }

  override async publish(result: WorkerResult): Promise<void> {
    await super.publish(result);
    if (this.published.length >= this.#count)
      this.#controller.abort();
  }
}

async function waitUntil(ready: () => boolean): Promise<void> {
  const deadline = Date.now() + 1000;
  while (!ready()) {
    const expired = Date.now() > deadline;
    if (expired)
      throw new Error('timed out');
    await sleep(5);
  }
}

function withTimeout(loop: Promise<void>): Promise<void> {
  return Promise.race([
    loop,
    sleep(1000).then(() => {
      throw new Error('loop did not stop');
    }),
  ]);
}

function reviewBody(): Buffer {
  return encodeCommand(sampleReviewCommand());
}

test('happy path publishes then acks', async () => {
  const controller = new AbortController();
  const source = new InMemoryCommandSource();
  const sink = new StopAfter(controller, 1);
  const logger = createRecordingLogger();
  let calls = 0;
  source.push(reviewBody());
  await withTimeout(
    runWorkerLoop({
      source,
      sink,
      execute: () => {
        calls += 1;
        return Promise.resolve(sampleReviewResult());
      },
      concurrency: 1,
      signal: controller.signal,
      logger,
      clock: new FakeClock(),
      workerId: 'worker-1',
      releaseDelayMs: 0,
    }),
  );
  assert.equal(sink.published.length, 1);
  assert.equal(source.acked.length, 1);
  assert.equal(source.rejected.length, 0);
  assert.equal(source.released.length, 0);
  assert.equal(calls, 1);
});

test('garbage is rejected and not executed', async () => {
  const controller = new AbortController();
  const source = new InMemoryCommandSource();
  const sink = new InMemoryResultSink();
  const logger = createRecordingLogger();
  let calls = 0;
  const loop = runWorkerLoop({
    source,
    sink,
    execute: () => {
      calls += 1;
      return Promise.resolve(sampleReviewResult());
    },
    concurrency: 1,
    signal: controller.signal,
    logger,
    clock: new FakeClock(),
    workerId: 'worker-1',
    releaseDelayMs: 0,
  });
  source.push(Buffer.from('not json'));
  await waitUntil(() => source.rejected.length === 1);
  controller.abort();
  await withTimeout(loop);
  assert.equal(sink.published.length, 0);
  assert.equal(calls, 0);
  const rejected = logger.entries.find((entry) => entry.message === 'command.rejected');
  assert.equal(rejected?.level, 'warn');
  assert.equal(rejected?.fields?.['code'], 'malformed');
});

test('an invalid command with a readable header gets one result and is acked', async () => {
  const controller = new AbortController();
  const source = new InMemoryCommandSource();
  const sink = new StopAfter(controller, 1);
  const logger = createRecordingLogger();
  let calls = 0;
  const command = sampleReviewCommand();
  source.push(Buffer.from(JSON.stringify({ ...command, model: '' })));
  await withTimeout(
    runWorkerLoop({
      source,
      sink,
      execute: () => {
        calls += 1;
        return Promise.resolve(sampleReviewResult());
      },
      concurrency: 1,
      signal: controller.signal,
      logger,
      clock: new FakeClock(),
      workerId: 'worker-1',
      releaseDelayMs: 0,
    }),
  );
  assert.equal(calls, 0);
  assert.equal(source.acked.length, 1);
  const published = sink.published[0];
  assert.ok(published);
  assert.equal(published.outcome.status, 'failed');
  if (published.outcome.status !== 'failed')
    return;
  assert.equal(published.outcome.failure.class, 'invalid-command');
  assert.equal(published.outcome.failure.code, 'invalid');
  assert.equal(published.outcome.failure.message.includes('(path: model)'), true);
  assert.equal(published.commandId, command.commandId);
  assert.equal(published.adapter.name, 'none');
});

test('a publish failure releases the delivery and the redelivery publishes once', async () => {
  const controller = new AbortController();
  const source = new InMemoryCommandSource();
  const sink = new StopAfter(controller, 1);
  const logger = createRecordingLogger();
  let calls = 0;
  sink.failNext('unroutable');
  source.push(reviewBody());
  await withTimeout(
    runWorkerLoop({
      source,
      sink,
      execute: () => {
        calls += 1;
        return Promise.resolve(sampleReviewResult());
      },
      concurrency: 1,
      signal: controller.signal,
      logger,
      clock: new FakeClock(),
      workerId: 'worker-1',
      releaseDelayMs: 0,
    }),
  );
  assert.equal(source.released.length, 1);
  assert.equal(sink.published.length, 1);
  assert.equal(source.acked.length, 1);
  assert.equal(calls, 2);
  const failed = logger.entries.find((entry) => entry.message === 'result.publish_failed');
  assert.equal(failed?.level, 'error');
  assert.equal(failed?.fields?.['status'], 'unroutable');
  const received = logger.entries.filter((entry) => entry.message === 'command.received');
  assert.equal(received[1]?.fields?.['redelivered'], true);
});

test('concurrency stays at the limit until a slot frees', async () => {
  const controller = new AbortController();
  const source = new InMemoryCommandSource();
  const sink = new StopAfter(controller, 3);
  const logger = createRecordingLogger();
  let calls = 0;
  let openGate: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    openGate = resolve;
  });
  source.push(reviewBody());
  source.push(reviewBody());
  source.push(reviewBody());
  const loop = runWorkerLoop({
    source,
    sink,
    execute: async () => {
      calls += 1;
      await gate;
      return sampleReviewResult();
    },
    concurrency: 2,
    signal: controller.signal,
    logger,
    clock: new FakeClock(),
    workerId: 'worker-1',
    releaseDelayMs: 0,
  });
  await waitUntil(() => calls === 2);
  await sleep(20);
  assert.equal(calls, 2);
  openGate();
  await withTimeout(loop);
  assert.equal(sink.published.length, 3);
  assert.equal(calls, 3);
});

test('shutdown drains the command in flight and does not take the next one', async () => {
  const controller = new AbortController();
  const source = new InMemoryCommandSource();
  const sink = new InMemoryResultSink();
  const logger = createRecordingLogger();
  const bodyA = reviewBody();
  const bodyB = encodeCommand(sampleDescribeCommand());
  let calls = 0;
  source.push(bodyA);
  await withTimeout(
    runWorkerLoop({
      source,
      sink,
      execute: async () => {
        calls += 1;
        controller.abort();
        source.push(bodyB);
        await sleep(50);
        return sampleReviewResult();
      },
      concurrency: 1,
      signal: controller.signal,
      logger,
      clock: new FakeClock(),
      workerId: 'worker-1',
      releaseDelayMs: 0,
    }),
  );
  assert.equal(calls, 1);
  assert.equal(sink.published.length, 1);
  assert.equal(source.acked.length, 1);
  assert.equal(source.acked[0]?.equals(bodyA), true);
  const next = await source.take(new AbortController().signal);
  assert.ok(next);
  assert.equal(next.body.equals(bodyB), true);
  assert.equal(next.redelivered, false);
});

test('an unexpected execute failure releases the delivery and the retry publishes', async () => {
  const controller = new AbortController();
  const source = new InMemoryCommandSource();
  const sink = new StopAfter(controller, 1);
  const logger = createRecordingLogger();
  let calls = 0;
  source.push(reviewBody());
  await withTimeout(
    runWorkerLoop({
      source,
      sink,
      execute: () => {
        calls += 1;
        if (calls === 1)
          return Promise.reject(new Error('boom'));
        return Promise.resolve(sampleReviewResult());
      },
      concurrency: 1,
      signal: controller.signal,
      logger,
      clock: new FakeClock(),
      workerId: 'worker-1',
      releaseDelayMs: 0,
    }),
  );
  assert.equal(calls, 2);
  assert.equal(source.released.length, 1);
  assert.equal(sink.published.length, 1);
  assert.equal(source.acked.length, 1);
  const crashed = logger.entries.find((entry) => entry.message === 'command.crashed');
  assert.equal(crashed?.level, 'error');
});
