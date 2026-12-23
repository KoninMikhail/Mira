/** Explicit Docker integration test; never connects to an operator database. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import pg from 'pg';

import { PilotAnalytics } from '../../src/adapters/store/postgres/pilot-analytics.ts';
import { migratePostgres } from '../../src/adapters/store/postgres/schema.ts';
import { reportWindows } from '../../src/core/analytics/report-window.ts';
import type { PilotEvent } from '../../src/core/analytics/types.ts';
import { checkPilotOperations } from './check-pilot-operations.ts';

void test('Postgres report: real windows, exposure before call, dedup, assessments, attribution and scope', async () => {
  const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
  const id = docker(
    'run',
    '--rm',
    '-d',
    '-p',
    '127.0.0.1::5432',
    '-e',
    'POSTGRES_PASSWORD=pilot-test',
    'postgres:16-alpine',
  );
  const pool = new pg.Pool({
    connectionString: `postgres://postgres:pilot-test@${docker('port', id, '5432/tcp')}/postgres`,
    connectionTimeoutMillis: 1000,
  });
  try {
    for (let i = 0; ; i++)
      try {
        await pool.query('SELECT 1');
        break;
      } catch (e) {
        if (i === 100)
          throw e;
        await delay(100);
      }

    await migratePostgres(pool);
    // Upgrade an existing pilot without making pre-upgrade queue history look observed.
    await pool.query(`CREATE TABLE pilot_project(project text PRIMARY KEY, since timestamptz NOT NULL DEFAULT now());
      INSERT INTO pilot_project VALUES ('group/app','2026-03-02')`);
    const pilot = new PilotAnalytics(pool, ['group/app', 'group/empty']);
    await Promise.all([pilot.initialize(), pilot.initialize()]);
    const coverage = await pool.query(
      "SELECT queue_since FROM pilot_project WHERE project='group/app'",
    );
    assert.ok(coverage.rows[0]?.queue_since instanceof Date);
    await pool.query(
      "UPDATE pilot_project SET since='2026-03-02T00:00:00Z', queue_since='2026-03-23T00:00:00Z'",
    );
    const p = 'group/app';
    const at = (d: number) => `2026-03-${String(d).padStart(2, '0')}T12:00:00Z`;
    const fact = (
      kind: PilotEvent['kind'],
      key: string,
      d: number,
      actor?: string,
    ): PilotEvent => ({ kind, key, at: at(d), ...(actor && { actor, name: `user${actor}` }) });
    await pilot.record(p, 1, [
      fact('eligible', 'a', 2),
      fact('auto', 'pub', 3),
      fact('owner', 'owner', 2, '1'),
      fact('call', 'same-mr', 4, '1'),
      fact('finding', 'one', 3),
      fact('finding', 'two', 3),
      fact('finding', 'three', 3),
    ]);
    await pilot.record(p, 1, [
      fact('auto', 'pub', 4),
      fact('finding', 'one', 4),
      fact('push', 'new-sha', 5, '2'),
      fact('push', 'third-sha', 6, '1'),
      fact('closed', 'close', 7),
      fact('push', 'after-close', 8, '3'),
    ]);
    await pilot.record(p, 2, [
      fact('call', 'a', 2, '1'),
      fact('call', 'b', 9, '1'),
      fact('call', 'b', 9, '1'),
      fact('call', 'c', 9, '2'),
      fact('call', 'd', 9, '2'),
    ]);
    await pilot.record('denied', 3, [fact('auto', 'p', 3)]);
    const assess = (key: string, label: string) =>
      execFileSync(
        'docker',
        [
          'exec',
          '-i',
          id,
          'psql',
          '-U',
          'postgres',
          '-v',
          `project=${p}`,
          '-v',
          'mr=1',
          '-v',
          `fingerprint=${key}`,
          '-v',
          `assessment=${label}`,
        ],
        {
          input: readFileSync(
            new URL('../../scripts/tools/assess-pilot-finding.sql', import.meta.url),
          ),
          stdio: ['pipe', 'pipe', 'pipe'],
        },
      );
    assess('one', 'mira_first');
    assess('one', 'mira_first');
    assess('two', 'human_first');
    assert.throws(() => assess('three', 'invalid'));
    assert.throws(() => assess('unknown', 'mira_first'));
    const now = new Date(at(23));
    const windows = reportWindows(new URLSearchParams('from=2026-02-23&to=2026-03-23'), now);
    const rows = await pilot.rows('trends', windows, p, now);
    const [unknown, first, second, quiet] = rows;
    assert.equal(unknown?.['period_status'], 'no_data');
    assert.equal(unknown?.['reviewed_mrs'], null);
    assert.equal(first?.['reviewed_mrs'], 1);
    assert.equal(first?.['eligible_mrs'], 1);
    assert.equal(first?.['covered_mrs'], 1);
    assert.equal(first?.['returning_authors'], 0);
    assert.equal(first?.['updated_mrs'], 1);
    assert.equal(first?.['authors_updated_own_mr'], 1);
    assert.equal(first?.['findings'], 3);
    assert.equal(first?.['assessed'], 2);
    assert.equal(first?.['mira_first_pct'], 50);
    assert.equal(second?.['returning_pct'], 100);
    assert.equal(second?.['returning_pct_delta_pp'], 100);
    assert.equal(second?.['calls'], 3);
    assert.equal(second?.['top_caller_pct'], 66.7);
    assert.equal(quiet?.['calls'], 0);
    assert.equal(quiet?.['mira_first_pct'], null);
    assert.equal((await pilot.rows('findings', windows, null, now)).length, 3);
    const people = await pilot.rows('participants', windows, null, now);
    assert.deepEqual(
      people.map((r) => [r['updater_id'], r['own_mr']]),
      [
        ['1', true],
        ['2', false],
      ],
    );
    assert.deepEqual(await pilot.rows('trends', windows, 'denied', now), []);
    const summaries = await pilot.rows('summary', windows, null, now);
    assert.equal(summaries[1]?.['active_projects'], 1);
    assert.equal(summaries[1]?.['configured_projects'], 2);
    assert.equal(first?.['avg_queue_depth'], null);
    await checkPilotOperations(pool, pilot);
  } finally {
    try {
      await pool.end();
    } finally {
      docker('rm', '-f', id);
    }
  }
});
