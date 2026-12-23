import assert from 'node:assert/strict';

import type { PilotAnalytics } from '../../src/adapters/store/postgres/pilot-analytics.ts';
import type { PgPoolLike } from '../../src/adapters/store/postgres/types.ts';
import { reportWindows } from '../../src/core/analytics/report-window.ts';

/** One day of overlapping admissions and commands on both sides of the reporting cutoff. */
export async function checkPilotOperations(pool: PgPoolLike, pilot: PilotAnalytics): Promise<void> {
  const project = 'group/app';
  const other = 'group/empty';
  const now = new Date('2026-03-10T12:00:00Z');
  const windows = reportWindows(new URLSearchParams('from=2026-03-09&to=2026-03-10'), now);
  const day = (n: number, time: string) => `2026-03-${String(n).padStart(2, '0')}T${time}Z`;
  await pool.query(`UPDATE pilot_project SET queue_since=$1`, [day(8, '00:00:00')]);
  // The consumer wins the race; a late producer and duplicate take must not reopen or extend it.
  await pilot.recordQueue(project, 'a', day(8, '22:00:00'), day(9, '12:00:00'));
  await pilot.recordQueue(project, 'a', day(8, '22:00:00'));
  await pilot.recordQueue(project, 'a', day(8, '22:00:00'), day(9, '17:00:00'));
  await pilot.recordQueue(project, 'b', day(9, '12:00:00'), day(10, '12:00:00'));
  await pilot.recordQueue(project, 'c', day(9, '06:00:00'));
  await pilot.recordQueue(other, 'd', day(9, '00:00:00'), day(10, '00:00:00'));
  await pilot.recordQueue('outside', 'e', day(9, '00:00:00'));
  const command = (
    id: string,
    p: string,
    kind: string,
    status: string,
    start: string,
    end: string,
  ) =>
    pool.query(
      `
    INSERT INTO worker_command(command_id,project_id,mr_iid,kind,status,attempt,head_sha,command,meta,deadline_at,created_at,updated_at)
    VALUES ($1,$2,7,$3,$4,1,'head','{}','{}',$5::timestamptz+interval '15 min',$5,$6)`,
      [id, p, kind, status, start, end],
    );
  for (const [id, p, at] of [
    ['one', project, '00:00:30'],
    ['two', project, '00:01:30'],
    ['three', other, '00:05:00'],
  ] as const) {
    await command(id, p, 'review', 'succeeded', day(9, '00:00:00'), day(9, at));
    await pilot.record(p, 7, [{ kind: 'explicit', key: id, at: day(9, at) }]);
  }
  await command(
    'no-live-publication',
    project,
    'review',
    'succeeded',
    day(9, '00:00:00'),
    day(9, '03:00:00'),
  );
  await command(
    'eventually-expired',
    project,
    'review',
    'expired',
    day(9, '22:00:00'),
    day(10, '00:00:30'),
  );
  await command(
    'still-pending',
    project,
    'review',
    'retry-wait',
    day(9, '23:44:00'),
    day(9, '23:55:00'),
  );
  await command(
    'too-young',
    project,
    'review',
    'dispatched',
    day(9, '23:45:00'),
    day(9, '23:45:00'),
  );
  await command(
    'failed-before-cutoff',
    project,
    'review',
    'failed',
    day(9, '20:00:00'),
    day(9, '22:00:00'),
  );
  await command(
    'not-review',
    project,
    'reply',
    'dispatched',
    day(9, '00:00:00'),
    day(9, '00:00:00'),
  );
  await command(
    'private',
    'outside',
    'review',
    'dispatched',
    day(9, '12:00:00'),
    day(9, '12:00:00'),
  );
  const [trend] = await pilot.rows('trends', windows, project, now);
  const [all] = await pilot.rows('summary', windows, null, now);
  assert.equal(trend?.['avg_review_seconds'], 60);
  assert.equal(all?.['avg_review_seconds'], 140);
  assert.equal(all?.['timed_reviews'], 3);
  assert.equal(trend?.['stuck_reviews'], 2);
  assert.equal(trend?.['became_stuck_reviews'], 4);
  assert.equal(all?.['stuck_reviews'], 2);
  assert.equal(trend?.['queue_observed_seconds'], 86400);
  assert.equal(trend?.['avg_queue_depth'], 1.75);
  assert.equal(all?.['avg_queue_depth'], 2.75);
  assert.equal(trend?.['avg_queue_wait_seconds'], 50400);
  const current = reportWindows(new URLSearchParams('from=2026-03-10&to=2026-03-11'), now);
  const [live] = await pilot.rows('trends', current, project, now);
  assert.equal(live?.['queue_observed_seconds'], 43200);
  assert.equal(live?.['avg_queue_depth'], 2);
  assert.equal(live?.['stuck_reviews'], 2);
  const pre = reportWindows(new URLSearchParams('from=2026-03-05&to=2026-03-06'), now);
  const [old] = await pilot.rows('trends', pre, project, now);
  assert.equal(old?.['avg_review_seconds'], null);
  assert.equal(old?.['stuck_reviews'], 0);
  assert.equal(old?.['avg_queue_depth'], null);
  const [idle] = await pilot.rows('trends', current, other, now);
  assert.equal(idle?.['avg_queue_depth'], 0);
}
