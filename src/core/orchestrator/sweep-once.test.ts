/** Sweeper: republish a due retry, and expire a command the worker never answered. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sampleReviewCommand } from '../../contracts/worker/fixtures.ts';
import type { WorkerFailure } from '../../contracts/worker/index.ts';
import { DEFAULT_DEADLINE_MS } from '../dispatch/index.ts';
import type { RecordedLog } from '../dispatch/recording-logger.ts';
import { resultHarness } from '../dispatch/result-harness.ts';
import { FakeCommandBus } from '../ports/fakes/index.ts';
import type { ResultHandler } from './handle-result.ts';
import { sweepOnce } from './sweep-once.ts';
import type { SweeperDeps } from './types.ts';

const t0 = new Date('2026-01-01T00:00:00.000Z');
const networkReset: WorkerFailure = { class: 'transient', code: 'network', message: 'reset' };

function logged(
  entries: readonly RecordedLog[],
  level: RecordedLog['level'],
  message: string,
): RecordedLog[] {
  return entries.filter((entry) => entry.level === level && entry.message === message);
}

function sweeperDeps(harness: ReturnType<typeof resultHarness>, bus: FakeCommandBus): SweeperDeps {
  return {
    ledger: harness.ledger,
    bus,
    handler: harness.handler,
    clock: harness.clock,
    deadlineMs: DEFAULT_DEADLINE_MS,
    graceMs: 30_000,
    batch: 10,
    logger: harness.logger,
  };
}

void test('an empty ledger sweeps nothing', async () => {
  const harness = resultHarness();
  const counts = await sweepOnce(sweeperDeps(harness, new FakeCommandBus()));
  assert.deepEqual(counts, { redispatched: 0, expired: 0 });
});

void test('a due retry is republished at the next attempt', async () => {
  const harness = resultHarness();
  const bus = new FakeCommandBus();
  const command = { ...sampleReviewCommand(), commandId: 'r1' };
  await harness.ledger.insert(command, { trigger: 'push' }, t0);
  await harness.ledger.scheduleRetry('r1', 1, new Date(t0.getTime() + 15_000), networkReset, t0);

  harness.clock.advance(10_000);
  assert.deepEqual(await sweepOnce(sweeperDeps(harness, bus)), { redispatched: 0, expired: 0 });

  harness.clock.advance(5_000);
  assert.deepEqual(await sweepOnce(sweeperDeps(harness, bus)), { redispatched: 1, expired: 0 });
  const published = bus.published[0];
  assert.ok(published);
  const due = new Date(t0.getTime() + 15_000);
  assert.equal(published.attempt, 2);
  assert.equal(published.issuedAt, due.toISOString());
  assert.equal(
    published.deadlineAt,
    new Date(due.getTime() + DEFAULT_DEADLINE_MS.review).toISOString(),
  );
  const record = await harness.ledger.get('r1');
  assert.equal(record?.status, 'dispatched');
  assert.equal(record?.attempt, 2);
});

void test('an unroutable republish is still counted', async () => {
  const harness = resultHarness();
  const bus = new FakeCommandBus();
  bus.status = 'unroutable';
  const command = { ...sampleReviewCommand(), commandId: 'r1' };
  await harness.ledger.insert(command, { trigger: 'push' }, t0);
  await harness.ledger.scheduleRetry('r1', 1, new Date(t0.getTime() + 15_000), networkReset, t0);
  harness.clock.advance(15_000);

  const counts = await sweepOnce(sweeperDeps(harness, bus));
  assert.deepEqual(counts, { redispatched: 1, expired: 0 });
  const entries = logged(harness.logger.entries, 'error', 'sweeper.publish_failed');
  assert.equal(entries[0]?.fields['status'], 'unroutable');
});

void test('an overdue dispatch at attempt 1 becomes a delayed retry', async () => {
  const harness = resultHarness();
  const command = { ...sampleReviewCommand(), commandId: 'r1' };
  await harness.ledger.insert(command, { trigger: 'push' }, t0);
  harness.clock.advance(15 * 60 * 1000 + 31_000);

  const counts = await sweepOnce(sweeperDeps(harness, new FakeCommandBus()));
  assert.deepEqual(counts, { redispatched: 0, expired: 1 });
  const record = await harness.ledger.get('r1');
  assert.equal(record?.status, 'retry-wait');
});

void test('one expire failure does not skip the next overdue command', async () => {
  const harness = resultHarness();
  const early = new Date(t0.getTime() + 60_000).toISOString();
  const later = new Date(t0.getTime() + 120_000).toISOString();
  await harness.ledger.insert(
    { ...sampleReviewCommand(), commandId: 'a1', deadlineAt: early },
    {},
    t0,
  );
  await harness.ledger.insert(
    { ...sampleReviewCommand(), commandId: 'a2', deadlineAt: later },
    {},
    t0,
  );
  harness.clock.advance(120_000 + 31_000);
  const seen: string[] = [];
  const real = harness.handler;
  const handler: ResultHandler = {
    handle: (result) => real.handle(result),
    expire(record) {
      seen.push(record.commandId);
      if (record.commandId === 'a1')
        return Promise.reject(new Error('boom'));
      return real.expire(record);
    },
  };

  const counts = await sweepOnce({ ...sweeperDeps(harness, new FakeCommandBus()), handler });
  assert.deepEqual(counts, { redispatched: 0, expired: 1 });
  assert.deepEqual(seen, ['a1', 'a2']);
  assert.equal(
    logged(harness.logger.entries, 'error', 'sweeper.expire_failed')[0]?.fields['message'],
    'boom',
  );
});
