import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DEFAULT_DEADLINE_MS } from '../dispatch/index.ts';
import { resultHarness } from '../dispatch/result-harness.ts';
import { FakeCommandBus, InMemoryCommandLedger } from '../ports/fakes/index.ts';
import { runCommandSweeper } from './run-command-sweeper.ts';
import type { SweeperDeps } from './types.ts';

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

void test('the sweeper loop stops after the signal aborts', async () => {
  const harness = resultHarness();
  const controller = new AbortController();
  const ledger = new InMemoryCommandLedger();
  let calls = 0;
  const spy: SweeperDeps['ledger'] = {
    insert: (command, meta, now) => ledger.insert(command, meta, now),
    get: (commandId) => ledger.get(commandId),
    finish: (commandId, attempt, status, failure, now) =>
      ledger.finish(commandId, attempt, status, failure, now),
    scheduleRetry: (commandId, attempt, dueAt, failure, now) =>
      ledger.scheduleRetry(commandId, attempt, dueAt, failure, now),
    claimDue: (now, limit, rebuild) => {
      calls += 1;
      controller.abort();
      return ledger.claimDue(now, limit, rebuild);
    },
    overdue: (now, graceMs, limit) => ledger.overdue(now, graceMs, limit),
    listActive: (projectId, mrIid, limit) => ledger.listActive(projectId, mrIid, limit),
  };

  await runCommandSweeper({
    ...sweeperDeps(harness, new FakeCommandBus()),
    ledger: spy,
    intervalMs: 10,
    signal: controller.signal,
  });
  assert.ok(calls >= 1);
});
