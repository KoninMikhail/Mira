/** Shared behavior suite for CommandLedger adapters; called from adapter tests. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { sampleReviewCommand } from '../../contracts/worker/fixtures.ts';
import type { ReviewCommand, WorkerFailure } from '../../contracts/worker/index.ts';
import type { CommandLedger, CommandMeta, CommandRecord } from '../../core/ports/index.ts';
import { isPresent } from '../../shared/lib/guards/index.ts';

const t0 = new Date('2026-01-01T00:00:00.000Z');
const headSha = 'a'.repeat(40);

const meta: CommandMeta = {
  reviewKey: {
    projectId: 'group/app',
    mrIid: 42,
    headSha,
    promptVersion: 'review.v1',
    partitionVersion: 'single.v1',
  },
  trigger: 'push',
};

const failure: WorkerFailure = { class: 'transient', code: 'network', message: 'reset' };

function at(minutes: number, seconds = 0): Date {
  return new Date(t0.getTime() + (minutes * 60 + seconds) * 1000);
}

function dispatchedRecord(command: ReviewCommand, now: Date): CommandRecord {
  return {
    commandId: command.commandId,
    kind: 'review',
    projectId: 'group/app',
    mrIid: 42,
    headSha,
    attempt: command.attempt,
    status: 'dispatched',
    command,
    meta,
    deadlineAt: command.deadlineAt,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

/**
 * Registers one `test` per contract row. `idPrefix` keeps ids unique on a shared table.
 * Rows 10–12 keep only ids from this run so foreign rows do not change the assertion.
 */
export function runCommandLedgerContract(
  name: string,
  makeLedger: () => Promise<CommandLedger>,
  options?: { idPrefix?: string },
): void {
  const prefix = options?.idPrefix ?? '';
  const id = (row: number, rowName: string): string => `${prefix}${String(row)}-${rowName}`;

  function reviewCommand(row: number, rowName: string): ReviewCommand {
    return { ...sampleReviewCommand(), commandId: id(row, rowName) };
  }

  function inThisRun(records: readonly CommandRecord[]): CommandRecord[] {
    return records.filter((record) => record.commandId.startsWith(prefix));
  }

  async function inserted(
    row: number,
    rowName = 'r1',
  ): Promise<{ ledger: CommandLedger; command: ReviewCommand }> {
    const ledger = await makeLedger();
    const command = reviewCommand(row, rowName);
    assert.equal(await ledger.insert(command, meta, t0), 'inserted');
    return { ledger, command };
  }

  describe(`CommandLedger contract: ${name}`, { concurrency: false }, () => {
    test('row 1: insert stores a dispatched record without optional keys', async () => {
      const ledger = await makeLedger();
      const command = reviewCommand(1, 'r1');
      assert.equal(await ledger.insert(command, meta, t0), 'inserted');
      assert.deepEqual(await ledger.get(command.commandId), dispatchedRecord(command, t0));
    });

    test('row 2: a second insert returns exists and keeps the first record', async () => {
      const { ledger, command } = await inserted(2);
      const reviewKey = meta.reviewKey;
      if (!isPresent(reviewKey))
        throw new Error('fixture review key missing');
      const otherMeta: CommandMeta = { reviewKey, trigger: 'chatops' };
      assert.equal(await ledger.insert(command, otherMeta, at(1)), 'exists');
      assert.deepEqual(await ledger.get(command.commandId), dispatchedRecord(command, t0));
    });

    test('row 3: get of an unknown id is undefined', async () => {
      const ledger = await makeLedger();
      assert.equal(await ledger.get(id(3, 'missing')), undefined);
    });

    test('row 4: finish succeeds once for the current attempt', async () => {
      const { ledger, command } = await inserted(4);
      assert.equal(await ledger.finish(command.commandId, 1, 'succeeded', undefined, at(1)), true);
      const stored = await ledger.get(command.commandId);
      assert.equal(stored?.status, 'succeeded');
      assert.equal(stored?.updatedAt, at(1).toISOString());
      assert.equal(await ledger.finish(command.commandId, 1, 'succeeded', undefined, at(1)), false);
    });

    test('row 5: finish with a different attempt does not change the row', async () => {
      const { ledger, command } = await inserted(5);
      assert.equal(await ledger.finish(command.commandId, 2, 'failed', failure, at(1)), false);
      assert.equal((await ledger.get(command.commandId))?.status, 'dispatched');
    });

    test('row 6: finish failed stores lastFailure', async () => {
      const { ledger, command } = await inserted(6);
      assert.equal(await ledger.finish(command.commandId, 1, 'failed', failure, at(1)), true);
      assert.deepEqual((await ledger.get(command.commandId))?.lastFailure, failure);
    });

    test('row 7: scheduleRetry moves to retry-wait and blocks finish', async () => {
      const { ledger, command } = await inserted(7);
      assert.equal(await ledger.scheduleRetry(command.commandId, 1, at(2), failure, at(1)), true);
      assert.deepEqual(await ledger.get(command.commandId), {
        ...dispatchedRecord(command, t0),
        status: 'retry-wait',
        dueAt: at(2).toISOString(),
        lastFailure: failure,
        updatedAt: at(1).toISOString(),
      });
      assert.equal(await ledger.scheduleRetry(command.commandId, 1, at(2), failure, at(1)), false);
      assert.equal(await ledger.finish(command.commandId, 1, 'succeeded', undefined, at(1)), false);
    });

    test('row 8: claimDue before the due time returns nothing and does not rebuild', async () => {
      const { ledger, command } = await inserted(8);
      assert.equal(await ledger.scheduleRetry(command.commandId, 1, at(2), failure, at(1)), true);
      let calls = 0;
      const claimed = await ledger.claimDue(at(1, 59), 10, (record) => {
        calls += 1;
        return record.command;
      });
      assert.deepEqual(claimed, []);
      assert.equal(calls, 0);
    });

    test('row 9: claimDue rebuilds one due command and a second claim is empty', async () => {
      const { ledger, command } = await inserted(9);
      assert.equal(await ledger.scheduleRetry(command.commandId, 1, at(2), failure, at(1)), true);
      const claimed = await ledger.claimDue(at(2), 10, (record) => ({
        ...record.command,
        attempt: 2,
        issuedAt: at(2).toISOString(),
        deadlineAt: at(17).toISOString(),
      }));
      const rebuilt: ReviewCommand = {
        ...command,
        attempt: 2,
        issuedAt: at(2).toISOString(),
        deadlineAt: at(17).toISOString(),
      };
      assert.deepEqual(claimed, [
        {
          ...dispatchedRecord(rebuilt, t0),
          lastFailure: failure,
          updatedAt: at(2).toISOString(),
        },
      ]);
      assert.deepEqual(await ledger.claimDue(at(3), 10, (record) => record.command), []);
    });

    test('row 10: claimDue returns the earliest due rows up to the limit', async () => {
      const ledger = await makeLedger();
      const dueMinute: Readonly<Record<string, number>> = { r1: 3, r2: 1, r3: 2 };
      for (const rowName of ['r1', 'r2', 'r3']) {
        const command = reviewCommand(10, rowName);
        assert.equal(await ledger.insert(command, meta, t0), 'inserted');
        const due = dueMinute[rowName];
        if (!isPresent(due))
          throw new Error(`missing due minute for ${rowName}`);
        assert.equal(
          await ledger.scheduleRetry(command.commandId, 1, at(due), failure, at(1)),
          true,
        );
      }
      const claimed = inThisRun(
        await ledger.claimDue(at(5), 2, (record) => ({
          ...record.command,
          attempt: record.attempt + 1,
          issuedAt: at(5).toISOString(),
          deadlineAt: at(20).toISOString(),
        })),
      );
      assert.deepEqual(
        claimed.map((record) => record.commandId),
        [id(10, 'r2'), id(10, 'r3')],
      );
      assert.equal((await ledger.get(id(10, 'r1')))?.status, 'retry-wait');
    });

    test('row 11: overdue waits until deadline plus grace', async () => {
      const { ledger, command } = await inserted(11);
      assert.deepEqual(inThisRun(await ledger.overdue(at(15, 20), 30_000, 10)), []);
      const overdue = inThisRun(await ledger.overdue(at(15, 31), 30_000, 10));
      assert.deepEqual(overdue, [dispatchedRecord(command, t0)]);
    });

    test('row 12: a finished command and a retry-wait command are not overdue', async () => {
      const { ledger, command } = await inserted(12);
      assert.equal(await ledger.finish(command.commandId, 1, 'succeeded', undefined, at(16)), true);
      assert.deepEqual(inThisRun(await ledger.overdue(at(16), 30_000, 10)), []);

      const waiting = reviewCommand(12, 'r2');
      assert.equal(await ledger.insert(waiting, meta, t0), 'inserted');
      assert.equal(await ledger.scheduleRetry(waiting.commandId, 1, at(1), failure, at(1)), true);
      const overdue = inThisRun(await ledger.overdue(at(30), 30_000, 10));
      assert.equal(
        overdue.some((record) => record.commandId === waiting.commandId),
        false,
      );
      assert.deepEqual(overdue, []);
    });

    test('row 15: exactly one of two concurrent finish calls wins', async () => {
      const { ledger, command } = await inserted(15);
      const outcomes = await Promise.all([
        ledger.finish(command.commandId, 1, 'succeeded', undefined, at(1)),
        ledger.finish(command.commandId, 1, 'failed', failure, at(1)),
      ]);
      assert.equal(outcomes.filter((won) => won).length, 1);
    });

    test('row 16: get returns a copy the caller cannot mutate', async () => {
      const { ledger, command } = await inserted(16);
      const first = await ledger.get(command.commandId);
      assert.ok(first);
      first.command.model = 'x';
      assert.equal((await ledger.get(command.commandId))?.command.model, 'gpt-test');
    });

    test('row 17: listActive returns in-flight rows of one MR only', async () => {
      const { ledger, command } = await inserted(17);
      const done = reviewCommand(17, 'r2');
      assert.equal(await ledger.insert(done, meta, at(1)), 'inserted');
      assert.equal(await ledger.finish(done.commandId, 1, 'succeeded', undefined, at(2)), true);

      assert.deepEqual(inThisRun(await ledger.listActive('group/app', 42, 100)), [
        dispatchedRecord(command, t0),
      ]);
      assert.deepEqual(inThisRun(await ledger.listActive('group/app', 43, 100)), []);
    });
  });
}
