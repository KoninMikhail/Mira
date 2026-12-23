/**
 * Unit tests for Postgres review-status reads using a fake `PgPoolLike`.
 * Same approach as `postgres-store.test.ts`: no database connection.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { PostgresReviewStatusQuery } from './operator-query.ts';
import type { PgPoolLike, PgQueryResult } from './types.ts';

interface CapturedQuery {
  text: string;
  params: readonly unknown[] | undefined;
}

function createFakePool(): { pool: PgPoolLike; queries: CapturedQuery[] } {
  const queries: CapturedQuery[] = [];
  const pool: PgPoolLike = {
    async query<R = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[],
    ): Promise<PgQueryResult<R>> {
      queries.push({ text, params });
      return { rows: [] };
    },
  };
  return { pool, queries };
}

function createScriptedPool(rowsFor: (text: string) => unknown[]): {
  pool: PgPoolLike;
  queries: CapturedQuery[];
} {
  const queries: CapturedQuery[] = [];
  const pool: PgPoolLike = {
    async query<R = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[],
    ): Promise<PgQueryResult<R>> {
      queries.push({ text, params });
      return { rows: rowsFor(text) as R[] };
    },
  };
  return { pool, queries };
}

function selectTexts(queries: readonly CapturedQuery[]): CapturedQuery[] {
  return queries.filter((query) => /^\s*SELECT/i.test(query.text));
}

void test('PostgresReviewStatusQuery: migrates once, then lists with clamped limits', async () => {
  const { pool, queries } = createFakePool();
  const query = new PostgresReviewStatusQuery({ pool });

  await query.listReviews({});
  await query.listReviews({ limit: 0 });
  await query.listReviews({ limit: 500 });
  await query.listReviews({ limit: Number.NaN });
  await query.listIgnores({});

  assert.match(queries[0]?.text ?? '', /CREATE TABLE IF NOT EXISTS mr_review/);
  assert.match(queries[1]?.text ?? '', /CREATE TABLE IF NOT EXISTS finding_record/);
  assert.match(queries[2]?.text ?? '', /CREATE TABLE IF NOT EXISTS mr_ignore/);
  assert.match(queries[3]?.text ?? '', /CREATE TABLE IF NOT EXISTS worker_command/);
  assert.match(queries[6]?.text ?? '', /CREATE TABLE IF NOT EXISTS mr_ci_watch/);
  assert.equal(queries.filter((item) => item.text.includes('CREATE TABLE')).length, 5);

  const reviewSelects = queries.filter((item) => item.text.includes('FROM mr_review r'));
  assert.equal(reviewSelects.length, 4);
  assert.equal(reviewSelects[0]?.text.includes('WHERE'), false);
  assert.match(
    reviewSelects[0]?.text ?? '',
    /ORDER BY r\.created_at DESC, r\.project_id ASC, r\.mr_iid ASC, r\.head_sha ASC, r\.prompt_version ASC, r\.partition_version ASC/,
  );
  assert.deepEqual(
    reviewSelects.map((item) => item.params?.at(-1)),
    [50, 1, 100, 50],
  );
});

void test('PostgresReviewStatusQuery: listReviews binds filters and matches one finding', async () => {
  const { pool, queries } = createFakePool();
  const query = new PostgresReviewStatusQuery({ pool });

  await query.listReviews({
    projectId: 'group/app',
    mrIid: 7,
    verdict: 'risks',
    severity: 'major',
    category: 'bug',
    limit: 500,
  });

  const select = queries.find((item) => item.text.includes('FROM mr_review r'));
  assert.ok(select);
  assert.match(select.text, /r\.project_id = \$1/);
  assert.match(select.text, /r\.mr_iid = \$2/);
  assert.match(select.text, /r\.verdict = \$3/);
  assert.match(select.text, /EXISTS \(/);
  assert.match(select.text, /FROM finding_record f/);
  assert.match(select.text, /f\.severity = \$4 AND f\.category = \$5/);
  assert.match(select.text, /LIMIT \$6/);
  assert.deepEqual(select.params, ['group/app', 7, 'risks', 'major', 'bug', 100]);
});

void test('PostgresReviewStatusQuery: listFindings joins the review for verdict and order', async () => {
  const { pool, queries } = createFakePool();
  const query = new PostgresReviewStatusQuery({ pool });

  await query.listFindings({
    projectId: 'group/app',
    mrIid: 7,
    verdict: 'risks',
    severity: 'major',
    category: 'bug',
  });

  const select = queries.find((item) => item.text.includes('FROM finding_record f'));
  assert.ok(select);
  assert.match(select.text, /INNER JOIN mr_review r/);
  assert.match(select.text, /f\.project_id = \$1/);
  assert.match(select.text, /f\.mr_iid = \$2/);
  assert.match(select.text, /r\.verdict = \$3/);
  assert.match(select.text, /f\.severity = \$4/);
  assert.match(select.text, /f\.category = \$5/);
  assert.match(select.text, /ORDER BY r\.created_at DESC/);
  assert.match(select.text, /f\.fingerprint ASC/);
  assert.match(select.text, /LIMIT \$6/);
  assert.deepEqual(select.params, ['group/app', 7, 'risks', 'major', 'bug', 50]);
});

void test('PostgresReviewStatusQuery: listIgnores binds project, MR, and limit', async () => {
  const { pool, queries } = createFakePool();
  const query = new PostgresReviewStatusQuery({ pool });

  await query.listIgnores({ projectId: 'group/app', mrIid: 7, limit: 0 });

  const select = queries.find((item) => item.text.includes('FROM mr_ignore i'));
  assert.ok(select);
  assert.match(
    select.text,
    /ORDER BY i\.created_at DESC, i\.project_id ASC, i\.mr_iid ASC, i\.fingerprint ASC/,
  );
  assert.deepEqual(select.params, ['group/app', 7, 1]);
});

void test('PostgresReviewStatusQuery: getReview returns undefined without a finding read', async () => {
  const { pool, queries } = createFakePool();
  const query = new PostgresReviewStatusQuery({ pool });
  const key = {
    projectId: 'group/app',
    mrIid: 7,
    headSha: 'sha-a',
    promptVersion: 'review.v1',
    partitionVersion: 'single.v1',
  };

  assert.equal(await query.getReview(key), undefined);

  const selects = selectTexts(queries);
  assert.equal(selects.length, 1);
  assert.match(selects[0]?.text ?? '', /FROM mr_review/);
  assert.equal((selects[0]?.text ?? '').includes('finding_record'), false);
  assert.deepEqual(selects[0]?.params, [
    key.projectId,
    key.mrIid,
    key.headSha,
    key.promptVersion,
    key.partitionVersion,
  ]);
});

void test('PostgresReviewStatusQuery: maps snake_case rows and timestamptz values', async () => {
  const createdAt = new Date('2024-06-01T12:00:00.000Z');
  const { pool } = createScriptedPool((text) => {
    const table = text.match(/FROM\s+(\w+)/)?.[1];
    if (table === 'finding_record')
      return [
        {
          project_id: 'group/app',
          mr_iid: 7,
          head_sha: 'sha-a',
          prompt_version: 'review.v1',
          partition_version: 'single.v1',
          fingerprint: 'fp-a',
          severity: 'minor',
          category: 'style',
          file_path: 'src/b.ts',
          message: 'prefer const',
          line_start: null,
          line_end: 4,
        },
      ];
    if (table === 'mr_review')
      return [
        {
          project_id: 'group/app',
          mr_iid: 7,
          head_sha: 'sha-a',
          prompt_version: 'review.v1',
          partition_version: 'single.v1',
          verdict: 'risks',
          summary: 'one issue',
          created_at: createdAt,
        },
      ];
    if (table === 'mr_ignore')
      return [
        {
          project_id: 'group/app',
          mr_iid: 7,
          fingerprint: 'fp-mute',
          created_at: '2024-01-02T00:00:00.000Z',
        },
      ];
    return [];
  });
  const query = new PostgresReviewStatusQuery({ pool });
  const key = {
    projectId: 'group/app',
    mrIid: 7,
    headSha: 'sha-a',
    promptVersion: 'review.v1',
    partitionVersion: 'single.v1',
  };

  const reviews = await query.listReviews({ projectId: 'group/app' });
  assert.deepEqual(reviews, [
    {
      projectId: 'group/app',
      mrIid: 7,
      headSha: 'sha-a',
      promptVersion: 'review.v1',
      partitionVersion: 'single.v1',
      verdict: 'risks',
      summary: 'one issue',
      createdAt: '2024-06-01T12:00:00.000Z',
    },
  ]);

  const findings = await query.listFindings({});
  assert.deepEqual(findings, [
    {
      projectId: 'group/app',
      mrIid: 7,
      headSha: 'sha-a',
      promptVersion: 'review.v1',
      partitionVersion: 'single.v1',
      fingerprint: 'fp-a',
      severity: 'minor',
      category: 'style',
      filePath: 'src/b.ts',
      message: 'prefer const',
      lineStart: null,
      lineEnd: 4,
    },
  ]);

  const detail = await query.getReview(key);
  assert.equal(detail?.review.createdAt, '2024-06-01T12:00:00.000Z');
  assert.equal(detail?.findings[0]?.lineStart, null);
  assert.equal(detail?.findings[0]?.lineEnd, 4);

  const ignores = await query.listIgnores({ projectId: 'group/app' });
  assert.deepEqual(ignores, [
    {
      projectId: 'group/app',
      mrIid: 7,
      fingerprint: 'fp-mute',
      createdAt: '2024-01-02T00:00:00.000Z',
    },
  ]);
});
