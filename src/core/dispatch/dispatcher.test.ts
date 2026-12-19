/** Dispatcher: one command through the ledger and the bus, or a reason it was not sent. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildCommand } from './build-command.ts';
import { dispatchHarness } from './dispatch-harness.ts';
import { createDispatcher, type DispatchRequest } from './dispatcher.ts';
import type { RecordedLog } from './recording-logger.ts';
import { sampleDiffRefs } from './sample-diff-refs.ts';
import { sampleMrContext } from './sample-mr-context.ts';
import { samplePolicy } from './sample-policy.ts';

const t0 = new Date('2026-01-01T00:00:00.000Z');
const headSha = 'a'.repeat(40);

function review(id = 'review:1'): DispatchRequest<'review'> {
  return {
    kind: 'review',
    commandId: id,
    projectId: 'group/app',
    mrIid: 42,
    policy: samplePolicy(),
    payload: { trigger: 'push', mode: 'standard' },
    meta: { trigger: 'push' },
  };
}

function expectedReviewCommand(commandId: string) {
  return buildCommand({
    kind: 'review',
    commandId,
    attempt: 1,
    now: t0,
    deadlineMs: 900_000,
    route: 'default',
    model: 'gpt-test',
    headSha,
    mr: sampleMrContext(),
    diffRefs: sampleDiffRefs(),
    httpUrl: 'https://gitlab.example.com/group/app.git',
    policy: samplePolicy(),
    maxFindings: 50,
    payload: { trigger: 'push', mode: 'standard' },
  });
}

function logged(
  entries: readonly RecordedLog[],
  level: RecordedLog['level'],
  message: string,
): RecordedLog[] {
  return entries.filter((entry) => entry.level === level && entry.message === message);
}

void test('dispatch publishes one review command and records it', async () => {
  const { deps, bus, ledger, logger } = dispatchHarness();
  const outcome = await createDispatcher(deps).dispatch(review());

  assert.equal(outcome, 'dispatched');
  assert.equal(bus.published.length, 1);
  assert.deepEqual(bus.published[0], expectedReviewCommand('review:1'));
  const row = await ledger.get('review:1');
  assert.ok(row);
  assert.equal(row.status, 'dispatched');
  assert.deepEqual(row.meta, { trigger: 'push' });
  assert.deepEqual(logged(logger.entries, 'info', 'dispatch.sent'), [
    {
      level: 'info',
      message: 'dispatch.sent',
      fields: {
        command_id: 'review:1',
        kind: 'review',
        route: 'default',
        model: 'gpt-test',
        attempt: 1,
      },
    },
  ]);
});

void test('dispatch returns duplicate when the ledger already holds the id', async () => {
  const { deps, reader, ledger, bus } = dispatchHarness();
  await ledger.insert(expectedReviewCommand('review:1'), { trigger: 'push' }, t0);

  const outcome = await createDispatcher(deps).dispatch(review());

  assert.equal(outcome, 'duplicate');
  assert.deepEqual(reader.requestedRefs, []);
  assert.deepEqual(bus.published, []);
});

void test('dispatch returns no-diff-refs when GitLab has no diff refs', async () => {
  const { deps, reader, ledger, bus, logger } = dispatchHarness();
  reader.diffRefs.clear();

  const outcome = await createDispatcher(deps).dispatch(review());

  assert.equal(outcome, 'no-diff-refs');
  assert.equal(await ledger.get('review:1'), undefined);
  assert.deepEqual(bus.published, []);
  assert.equal(logged(logger.entries, 'warn', 'dispatch.no_diff_refs').length, 1);
});

void test('dispatch returns stale-head when the MR head moved', async () => {
  const { deps, ledger, bus, logger } = dispatchHarness();
  const expected = 'd'.repeat(40);

  const outcome = await createDispatcher(deps).dispatch({ ...review(), expectedHeadSha: expected });

  assert.equal(outcome, 'stale-head');
  assert.equal(await ledger.get('review:1'), undefined);
  assert.deepEqual(bus.published, []);
  const [entry] = logged(logger.entries, 'info', 'dispatch.stale_head');
  assert.ok(entry);
  assert.equal(entry.fields['expected'], expected);
  assert.equal(entry.fields['actual'], headSha);
});

void test('dispatch sends a review when the expected head still matches', async () => {
  const { deps, bus } = dispatchHarness();
  const outcome = await createDispatcher(deps).dispatch({
    ...review(),
    expectedHeadSha: headSha,
  });

  assert.equal(outcome, 'dispatched');
  assert.equal(bus.published.length, 1);
});

void test('dispatch keeps the ledger row when the bus is unavailable', async () => {
  const { deps, bus, ledger, logger } = dispatchHarness();
  bus.status = 'unavailable';

  const outcome = await createDispatcher(deps).dispatch(review());

  assert.equal(outcome, 'bus-unavailable');
  const row = await ledger.get('review:1');
  assert.ok(row);
  assert.equal(row.status, 'dispatched');
  const [entry] = logged(logger.entries, 'error', 'dispatch.bus_failed');
  assert.ok(entry);
  assert.equal(entry.fields['status'], 'unavailable');
});

void test('dispatch rejects when route selection throws and writes nothing', async () => {
  const { deps, ledger, bus } = dispatchHarness({
    selectRoute: () => {
      throw new Error('no model');
    },
  });

  await assert.rejects(() => createDispatcher(deps).dispatch(review()), /no model/);
  assert.equal(await ledger.get('review:1'), undefined);
  assert.deepEqual(bus.published, []);
});

void test('dispatch uses the describe deadline', async () => {
  const { deps, bus } = dispatchHarness();
  const outcome = await createDispatcher(deps).dispatch({
    kind: 'describe',
    commandId: 'describe:1',
    projectId: 'group/app',
    mrIid: 42,
    policy: samplePolicy(),
    payload: { request: { role: 'user', body: '@mira describe' }, thread: [] },
    meta: {},
  });

  assert.equal(outcome, 'dispatched');
  assert.equal(bus.published[0]?.deadlineAt, '2026-01-01T00:05:00.000Z');
});

void test('concurrent dispatch of the same id publishes one command', async () => {
  const { deps, bus } = dispatchHarness();
  const dispatcher = createDispatcher(deps);
  const outcomes = await Promise.all([
    dispatcher.dispatch(review()),
    dispatcher.dispatch(review()),
  ]);
  outcomes.sort();

  assert.deepEqual(outcomes, ['dispatched', 'duplicate']);
  assert.equal(bus.published.length, 1);
});
