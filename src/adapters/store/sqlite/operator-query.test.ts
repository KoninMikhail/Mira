import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

/**
 * Unit tests for SQLite review-status reads (`:memory:` is not shared, so
 * seeds use a temp file the query reopens after migrate).
 */
import type { Finding, ReviewResult } from '../../../contracts/worker/index.ts';
import type { ReviewKey } from '../../../core/ports/index.ts';
import { findingFingerprint } from './finding-fingerprint.ts';
import { migrate } from './migrate.ts';
import { SqliteReviewStatusQuery } from './operator-query.ts';
import { SqliteStateStore } from './sqlite-state-store.ts';

interface ReviewSeed {
  projectId: string;
  mrIid: number;
  headSha: string;
  createdAt: string;
  promptVersion?: string;
  partitionVersion?: string;
  verdict?: string;
  summary?: string;
}

interface FindingSeed {
  projectId: string;
  mrIid: number;
  headSha: string;
  fingerprint: string;
  severity: string;
  category: string;
  createdAt?: string;
  promptVersion?: string;
  partitionVersion?: string;
  verdict?: string;
  summary?: string;
  filePath?: string;
  message?: string;
  lineStart?: number | null;
  lineEnd?: number | null;
}

interface IgnoreSeed {
  projectId: string;
  mrIid: number;
  fingerprint: string;
  createdAt: string;
}

function insertReview(db: DatabaseSync, row: ReviewSeed): void {
  db.prepare(
    `INSERT INTO MR_REVIEW (
       project_id, mr_iid, head_sha, prompt_version, partition_version,
       verdict, summary, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    row.projectId,
    row.mrIid,
    row.headSha,
    row.promptVersion ?? 'review.v1',
    row.partitionVersion ?? 'single.v1',
    row.verdict ?? 'ok',
    row.summary ?? 'summary',
    row.createdAt,
  );
}

function insertFinding(db: DatabaseSync, row: FindingSeed): void {
  db.prepare(
    `INSERT OR IGNORE INTO MR_REVIEW (
       project_id, mr_iid, head_sha, prompt_version, partition_version,
       verdict, summary, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    row.projectId,
    row.mrIid,
    row.headSha,
    row.promptVersion ?? 'review.v1',
    row.partitionVersion ?? 'single.v1',
    row.verdict ?? 'ok',
    row.summary ?? 'summary',
    row.createdAt ?? '2024-01-01T00:00:00.000Z',
  );
  db.prepare(
    `INSERT INTO FINDING_RECORD (
       project_id, mr_iid, head_sha, prompt_version, partition_version,
       fingerprint, severity, category, file_path, message, line_start, line_end
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    row.projectId,
    row.mrIid,
    row.headSha,
    row.promptVersion ?? 'review.v1',
    row.partitionVersion ?? 'single.v1',
    row.fingerprint,
    row.severity,
    row.category,
    row.filePath ?? 'src/a.ts',
    row.message ?? 'message',
    row.lineStart ?? null,
    row.lineEnd ?? null,
  );
}

function insertIgnore(db: DatabaseSync, row: IgnoreSeed): void {
  db.prepare(
    `INSERT INTO MR_IGNORE (project_id, mr_iid, fingerprint, created_at)
     VALUES (?, ?, ?, ?)`,
  ).run(row.projectId, row.mrIid, row.fingerprint, row.createdAt);
}

async function withQuery(
  seed: (db: DatabaseSync) => void,
  assertQuery: (query: SqliteReviewStatusQuery) => Promise<void>,
): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'mira-operator-query-'));
  const dbPath = join(dir, 'state.db');
  try {
    const db = new DatabaseSync(dbPath);
    try {
      migrate(db);
      seed(db);
    } finally {
      db.close();
    }

    const query = new SqliteReviewStatusQuery({ path: dbPath });
    try {
      await assertQuery(query);
    } finally {
      query.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

void test('SqliteReviewStatusQuery: migrate creates the status tables', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mira-operator-query-'));
  const dbPath = join(dir, 'state.db');
  try {
    const query = new SqliteReviewStatusQuery({ path: dbPath });
    query.close();

    const db = new DatabaseSync(dbPath);
    const names = db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`)
      .all() as unknown as Array<{ name: string }>;
    db.close();

    assert.deepEqual(names.map((row) => row.name).sort(), [
      'FINDING_RECORD',
      'MR_IGNORE',
      'MR_REVIEW',
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

void test('SqliteReviewStatusQuery: listReviews is newest first with a stable tie-break', async () => {
  await withQuery(
    (db) => {
      insertReview(db, {
        projectId: 'b',
        mrIid: 1,
        headSha: 'z',
        createdAt: '2024-01-01T00:00:00.000Z',
        verdict: 'ok',
      });
      insertReview(db, {
        projectId: 'a',
        mrIid: 2,
        headSha: 'a',
        createdAt: '2024-01-02T00:00:00.000Z',
        verdict: 'risks',
      });
      insertReview(db, {
        projectId: 'a',
        mrIid: 1,
        headSha: 'b',
        createdAt: '2024-01-02T00:00:00.000Z',
        verdict: 'risks',
      });
      insertReview(db, {
        projectId: 'a',
        mrIid: 1,
        headSha: 'a',
        createdAt: '2024-01-02T00:00:00.000Z',
        verdict: 'ok',
        summary: 'first',
      });
      insertReview(db, {
        projectId: 'a',
        mrIid: 1,
        headSha: 'a',
        promptVersion: 'review.v2',
        createdAt: '2024-01-02T00:00:00.000Z',
        verdict: 'ok',
      });
    },
    async (query) => {
      const reviews = await query.listReviews({});
      assert.deepEqual(
        reviews.map((review) => [
          review.projectId,
          review.mrIid,
          review.headSha,
          review.promptVersion,
        ]),
        [
          ['a', 1, 'a', 'review.v1'],
          ['a', 1, 'a', 'review.v2'],
          ['a', 1, 'b', 'review.v1'],
          ['a', 2, 'a', 'review.v1'],
          ['b', 1, 'z', 'review.v1'],
        ],
      );
      assert.equal(reviews[0]?.summary, 'first');
      assert.equal(reviews[0]?.createdAt, '2024-01-02T00:00:00.000Z');

      const projectA = await query.listReviews({ projectId: 'a', mrIid: 1, verdict: 'ok' });
      assert.deepEqual(
        projectA.map((review) => review.promptVersion),
        ['review.v1', 'review.v2'],
      );
    },
  );
});

void test('SqliteReviewStatusQuery: severity and category match one finding and do not duplicate', async () => {
  await withQuery(
    (db) => {
      insertReview(db, {
        projectId: 'a',
        mrIid: 1,
        headSha: 'sha-1',
        createdAt: '2024-01-02T00:00:00.000Z',
        verdict: 'risks',
      });
      insertFinding(db, {
        projectId: 'a',
        mrIid: 1,
        headSha: 'sha-1',
        createdAt: '2024-01-02T00:00:00.000Z',
        verdict: 'risks',
        fingerprint: 'fp-style',
        severity: 'major',
        category: 'style',
      });
      db.prepare(
        `INSERT INTO FINDING_RECORD (
           project_id, mr_iid, head_sha, prompt_version, partition_version,
           fingerprint, severity, category, file_path, message, line_start, line_end
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        'a',
        1,
        'sha-1',
        'review.v1',
        'single.v1',
        'fp-bug',
        'minor',
        'bug',
        'src/a.ts',
        'other',
        null,
        null,
      );
      insertFinding(db, {
        projectId: 'a',
        mrIid: 1,
        headSha: 'sha-2',
        createdAt: '2024-01-03T00:00:00.000Z',
        verdict: 'risks',
        fingerprint: 'fp-major-bug',
        severity: 'major',
        category: 'bug',
      });
    },
    async (query) => {
      const both = await query.listReviews({ severity: 'major', category: 'bug' });
      assert.deepEqual(
        both.map((review) => review.headSha),
        ['sha-2'],
      );

      const majors = await query.listReviews({ severity: 'major' });
      assert.deepEqual(
        majors.map((review) => review.headSha),
        ['sha-2', 'sha-1'],
      );
    },
  );
});

void test('SqliteReviewStatusQuery: limit defaults to 50 and clamps to 1..100', async () => {
  await withQuery(
    (db) => {
      for (let index = 0; index <= 100; index += 1)
        insertReview(db, {
          projectId: 'a',
          mrIid: 1,
          headSha: `sha-${index}`,
          createdAt: new Date(Date.UTC(2024, 0, 1, 0, 0, index)).toISOString(),
        });
    },
    async (query) => {
      const defaults = await query.listReviews({});
      assert.equal(defaults.length, 50);
      assert.equal(defaults[0]?.headSha, 'sha-100');
      assert.equal(defaults.at(-1)?.headSha, 'sha-51');

      const clampedHigh = await query.listReviews({ limit: 1000 });
      assert.equal(clampedHigh.length, 100);
      assert.equal(clampedHigh[0]?.headSha, 'sha-100');
      assert.equal(clampedHigh.at(-1)?.headSha, 'sha-1');

      const clampedLow = await query.listReviews({ limit: 0 });
      assert.deepEqual(
        clampedLow.map((review) => review.headSha),
        ['sha-100'],
      );

      const fractional = await query.listReviews({ limit: 1.9 });
      assert.equal(fractional.length, 1);

      const nan = await query.listReviews({ limit: Number.NaN });
      assert.equal(nan.length, 50);
    },
  );
});

void test('SqliteReviewStatusQuery: getReview returns findings or undefined', async () => {
  await withQuery(
    (db) => {
      insertFinding(db, {
        projectId: 'group/app',
        mrIid: 7,
        headSha: 'sha-a',
        createdAt: '2024-05-01T00:00:00.000Z',
        verdict: 'risks',
        summary: 'one issue',
        fingerprint: 'fp-b',
        severity: 'major',
        category: 'bug',
        filePath: 'src/a.ts',
        message: 'null dereference',
        lineStart: 10,
        lineEnd: 12,
      });
      db.prepare(
        `INSERT INTO FINDING_RECORD (
           project_id, mr_iid, head_sha, prompt_version, partition_version,
           fingerprint, severity, category, file_path, message, line_start, line_end
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        'group/app',
        7,
        'sha-a',
        'review.v1',
        'single.v1',
        'fp-a',
        'minor',
        'style',
        'src/b.ts',
        'prefer const',
        null,
        null,
      );
    },
    async (query) => {
      const key = {
        projectId: 'group/app',
        mrIid: 7,
        headSha: 'sha-a',
        promptVersion: 'review.v1',
        partitionVersion: 'single.v1',
      };
      const detail = await query.getReview(key);
      assert.equal(detail?.review.verdict, 'risks');
      assert.equal(detail?.review.summary, 'one issue');
      assert.deepEqual(
        detail?.findings.map((finding) => [
          finding.fingerprint,
          finding.lineStart,
          finding.lineEnd,
        ]),
        [
          ['fp-a', null, null],
          ['fp-b', 10, 12],
        ],
      );
      assert.equal(detail?.findings[1]?.filePath, 'src/a.ts');

      assert.equal(await query.getReview({ ...key, promptVersion: 'review.v2' }), undefined);
    },
  );
});

void test('SqliteReviewStatusQuery: listFindings follows review order and filters', async () => {
  await withQuery(
    (db) => {
      insertFinding(db, {
        projectId: 'a',
        mrIid: 1,
        headSha: 'old',
        createdAt: '2024-01-01T00:00:00.000Z',
        verdict: 'ok',
        fingerprint: 'fp-old',
        severity: 'minor',
        category: 'style',
      });
      insertFinding(db, {
        projectId: 'a',
        mrIid: 1,
        headSha: 'new',
        createdAt: '2024-01-03T00:00:00.000Z',
        verdict: 'risks',
        fingerprint: 'fp-b',
        severity: 'major',
        category: 'bug',
        message: 'bug b',
      });
      db.prepare(
        `INSERT INTO FINDING_RECORD (
           project_id, mr_iid, head_sha, prompt_version, partition_version,
           fingerprint, severity, category, file_path, message, line_start, line_end
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        'a',
        1,
        'new',
        'review.v1',
        'single.v1',
        'fp-a',
        'major',
        'bug',
        'src/a.ts',
        'bug a',
        3,
        4,
      );
    },
    async (query) => {
      const findings = await query.listFindings({ projectId: 'a' });
      assert.deepEqual(
        findings.map((finding) => [finding.headSha, finding.fingerprint]),
        [
          ['new', 'fp-a'],
          ['new', 'fp-b'],
          ['old', 'fp-old'],
        ],
      );

      const bugs = await query.listFindings({
        verdict: 'risks',
        severity: 'major',
        category: 'bug',
      });
      assert.deepEqual(
        bugs.map((finding) => finding.fingerprint),
        ['fp-a', 'fp-b'],
      );
      assert.equal(bugs[0]?.message, 'bug a');
      assert.equal(bugs[0]?.lineStart, 3);
    },
  );
});

void test('SqliteReviewStatusQuery: listIgnores is newest first and filtered', async () => {
  await withQuery(
    (db) => {
      insertIgnore(db, {
        projectId: 'b',
        mrIid: 1,
        fingerprint: 'fp-b',
        createdAt: '2024-01-03T00:00:00.000Z',
      });
      insertIgnore(db, {
        projectId: 'a',
        mrIid: 2,
        fingerprint: 'fp-2',
        createdAt: '2024-01-02T00:00:00.000Z',
      });
      insertIgnore(db, {
        projectId: 'a',
        mrIid: 1,
        fingerprint: 'fp-b',
        createdAt: '2024-01-02T00:00:00.000Z',
      });
      insertIgnore(db, {
        projectId: 'a',
        mrIid: 1,
        fingerprint: 'fp-a',
        createdAt: '2024-01-02T00:00:00.000Z',
      });
    },
    async (query) => {
      const ignores = await query.listIgnores({});
      assert.deepEqual(
        ignores.map((row) => [row.projectId, row.mrIid, row.fingerprint]),
        [
          ['b', 1, 'fp-b'],
          ['a', 1, 'fp-a'],
          ['a', 1, 'fp-b'],
          ['a', 2, 'fp-2'],
        ],
      );

      const filtered = await query.listIgnores({ projectId: 'a', mrIid: 1, limit: 0 });
      assert.deepEqual(
        filtered.map((row) => row.fingerprint),
        ['fp-a'],
      );
      assert.equal(filtered[0]?.createdAt, '2024-01-02T00:00:00.000Z');
    },
  );
});

void test('SqliteReviewStatusQuery: reads rows recorded by SqliteStateStore', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mira-operator-query-'));
  const dbPath = join(dir, 'state.db');
  const finding: Finding = {
    severity: 'major',
    category: 'bug',
    filePath: 'src/a.ts',
    message: 'null dereference',
    lineStart: 10,
    lineEnd: 12,
  };
  const key: ReviewKey = {
    projectId: 'group/app',
    mrIid: 7,
    headSha: 'sha-a',
    promptVersion: 'review.v1',
    partitionVersion: 'single.v1',
  };
  const result: ReviewResult = {
    verdict: 'risks',
    summary: 'one issue',
    findings: [finding],
  };

  try {
    const store = new SqliteStateStore({ path: dbPath });
    await store.record(key, result);
    await store.ignore(key.projectId, key.mrIid, 'fp-mute');
    store.close();

    const query = new SqliteReviewStatusQuery({ path: dbPath });
    try {
      const reviews = await query.listReviews({ projectId: key.projectId, mrIid: key.mrIid });
      assert.equal(reviews.length, 1);
      assert.equal(reviews[0]?.verdict, 'risks');
      assert.equal(reviews[0]?.summary, 'one issue');

      const detail = await query.getReview(key);
      assert.equal(detail?.findings.length, 1);
      assert.equal(detail?.findings[0]?.fingerprint, findingFingerprint(finding));
      assert.equal(detail?.findings[0]?.lineStart, 10);
      assert.equal(detail?.findings[0]?.lineEnd, 12);

      const listed = await query.listFindings({ severity: 'major', category: 'bug' });
      assert.equal(listed.length, 1);
      assert.equal(listed[0]?.filePath, 'src/a.ts');

      const ignores = await query.listIgnores({ projectId: key.projectId, mrIid: key.mrIid });
      assert.deepEqual(
        ignores.map((row) => row.fingerprint),
        ['fp-mute'],
      );
    } finally {
      query.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
