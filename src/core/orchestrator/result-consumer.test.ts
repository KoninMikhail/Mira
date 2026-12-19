/**
 * Result consumer: decode, handle, then ack. A bad body is dropped. A handler
 * error releases the delivery after the delay.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sampleReviewResult } from '../../contracts/worker/fixtures.ts';
import { encodeResult, type WorkerResult } from '../../contracts/worker/index.ts';
import { isPresent } from '../../shared/lib/guards/index.ts';
import { recordingLogger, type RecordedLog } from '../dispatch/recording-logger.ts';
import type { ResultHandler } from './handle-result.ts';
import { runResultConsumer, type ResultDelivery, type ResultSource } from './result-consumer.ts';

interface Tracked extends ResultDelivery {
  acks: number;
  releases: number;
}

function tracked(body: Buffer): Tracked {
  const delivery: Tracked = {
    body,
    acks: 0,
    releases: 0,
    ack() {
      delivery.acks += 1;
      return Promise.resolve();
    },
    release() {
      delivery.releases += 1;
      return Promise.resolve();
    },
  };
  return delivery;
}

function logged(
  entries: readonly RecordedLog[],
  level: RecordedLog['level'],
  message: string,
): RecordedLog[] {
  return entries.filter((entry) => entry.level === level && entry.message === message);
}

function queueSource(
  items: readonly Tracked[],
  controller: AbortController,
): ResultSource & { closed: boolean } {
  const pending = [...items];
  return {
    closed: false,
    async take(signal) {
      const next = pending.shift();
      if (isPresent(next))
        return next;
      controller.abort();
      if (signal.aborted)
        return;
      await new Promise<void>((resolve) => {
        signal.addEventListener('abort', () => resolve(), { once: true });
      });
    },
    close() {
      this.closed = true;
      return Promise.resolve();
    },
  };
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve = (): void => {
    throw new Error('deferred resolve was not installed');
  };
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return {
    promise,
    resolve() {
      resolve();
    },
  };
}
function idleHandler(): ResultHandler {
  return {
    handle() {
      return Promise.resolve('published');
    },
    expire() {
      return Promise.resolve('published');
    },
  };
}

void test('a valid result is handled once and acked', async () => {
  const controller = new AbortController();
  const delivery = tracked(encodeResult(sampleReviewResult()));
  const source = queueSource([delivery], controller);
  const seen: WorkerResult[] = [];
  const handler: ResultHandler = {
    handle(result) {
      seen.push(result);
      return Promise.resolve('published');
    },
    expire() {
      return Promise.resolve('published');
    },
  };

  await runResultConsumer({
    source,
    handler,
    signal: controller.signal,
    logger: recordingLogger(),
    releaseDelayMs: 0,
  });
  assert.deepEqual(seen, [sampleReviewResult()]);
  assert.equal(delivery.acks, 1);
  assert.equal(delivery.releases, 0);
  assert.equal(source.closed, false);
});

void test('an undecodable result is acked and not handled', async () => {
  const controller = new AbortController();
  const delivery = tracked(Buffer.from('{oops'));
  const source = queueSource([delivery], controller);
  let handled = 0;
  const handler: ResultHandler = {
    handle() {
      handled += 1;
      return Promise.resolve('published');
    },
    expire() {
      return Promise.resolve('published');
    },
  };
  const logger = recordingLogger();

  await runResultConsumer({
    source,
    handler,
    signal: controller.signal,
    logger,
    releaseDelayMs: 0,
  });
  assert.equal(handled, 0);
  assert.equal(delivery.acks, 1);
  assert.equal(delivery.releases, 0);
  assert.equal(logged(logger.entries, 'error', 'result.malformed').length, 1);
});

void test('a handler failure releases the delivery after the delay', async () => {
  const controller = new AbortController();
  const delivery = tracked(encodeResult(sampleReviewResult()));
  const source = queueSource([delivery], controller);
  const handler: ResultHandler = {
    handle() {
      return Promise.reject(new Error('gitlab down'));
    },
    expire() {
      return Promise.resolve('published');
    },
  };
  const logger = recordingLogger();

  await runResultConsumer({
    source,
    handler,
    signal: controller.signal,
    logger,
    releaseDelayMs: 0,
  });
  assert.equal(delivery.acks, 0);
  assert.equal(delivery.releases, 1);
  assert.equal(
    logged(logger.entries, 'error', 'result.handle_failed')[0]?.fields['message'],
    'gitlab down',
  );
});

void test('deliveries are handled one after another', async () => {
  const controller = new AbortController();
  const first = sampleReviewResult();
  const second = { ...sampleReviewResult(), commandId: 'review:group/app:42:bbbb' };
  const source = queueSource(
    [tracked(encodeResult(first)), tracked(encodeResult(second))],
    controller,
  );
  const events: string[] = [];
  const gate = deferred();
  const started = deferred();
  const handler: ResultHandler = {
    async handle(result) {
      events.push(`start:${result.commandId}`);
      const starts = events.filter((event) => event.startsWith('start')).length;
      if (starts === 1) {
        started.resolve();
        await gate.promise;
      }
      events.push(`end:${result.commandId}`);
      return 'published';
    },
    expire() {
      return Promise.resolve('published');
    },
  };

  const running = runResultConsumer({
    source,
    handler,
    signal: controller.signal,
    logger: recordingLogger(),
    releaseDelayMs: 0,
  });
  await started.promise;
  assert.deepEqual(events, [`start:${first.commandId}`]);
  gate.resolve();
  await running;
  assert.deepEqual(events, [
    `start:${first.commandId}`,
    `end:${first.commandId}`,
    `start:${second.commandId}`,
    `end:${second.commandId}`,
  ]);
});

void test('aborting while take waits leaves the source open', async () => {
  const controller = new AbortController();
  const taking = deferred();
  let closed = false;
  const source: ResultSource = {
    async take(signal) {
      taking.resolve();
      await new Promise<void>((resolve) => {
        if (signal.aborted) {
          resolve();
          return;
        }
        signal.addEventListener('abort', () => resolve(), { once: true });
      });
    },
    close() {
      closed = true;
      return Promise.resolve();
    },
  };

  const running = runResultConsumer({
    source,
    handler: idleHandler(),
    signal: controller.signal,
    logger: recordingLogger(),
    releaseDelayMs: 0,
  });
  await taking.promise;
  controller.abort();
  await running;
  assert.equal(closed, false);
});
