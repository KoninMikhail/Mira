/**
 * Read recorded reviews, findings, and ignores from the SQLite state store.
 * Opens and migrates like `SqliteStateStore`. Does not record reviews.
 */
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import type {
  ReviewStatusFilter,
  ReviewStatusQuery,
  StoredFinding,
  StoredIgnore,
  StoredReview,
} from '../../../core/operator/index.ts';
import { migrate } from './migrate.ts';
import type { SqliteStateStoreOptions } from './types.ts';

const DEFAULT_LIMIT = 50;
const MIN_LIMIT = 1;
const MAX_LIMIT = 100;

const REVIEW_ORDER =
  'r.created_at DESC, r.project_id ASC, r.mr_iid ASC, r.head_sha ASC, r.prompt_version ASC, r.partition_version ASC';

interface Binder {
  add(value: SQLInputValue): string;
  values(): SQLInputValue[];
}

interface ReviewRow {
  project_id: string;
  mr_iid: number;
  head_sha: string;
  prompt_version: string;
  partition_version: string;
  verdict: string;
  summary: string;
  created_at: string;
}

interface FindingRow {
  project_id: string;
  mr_iid: number;
  head_sha: string;
  prompt_version: string;
  partition_version: string;
  fingerprint: string;
  severity: string;
  category: string;
  file_path: string;
  message: string;
  line_start: number | null;
  line_end: number | null;
}

interface IgnoreRow {
  project_id: string;
  mr_iid: number;
  fingerprint: string;
  created_at: string;
}

type ReviewLookup = Parameters<ReviewStatusQuery['getReview']>[0];

/** `ReviewStatusQuery` over the same SQLite file `SqliteStateStore` uses. */
export class SqliteReviewStatusQuery implements ReviewStatusQuery {
  private readonly db: DatabaseSync;

  constructor(options: SqliteStateStoreOptions) {
    this.db = new DatabaseSync(options.path);
    migrate(this.db);
  }

  /** Close the underlying database connection. */
  close(): void {
    this.db.close();
  }

  listReviews(filter: ReviewStatusFilter): Promise<StoredReview[]> {
    const binder = createBinder();
    const where: string[] = [];
    addEqual(where, binder, 'r.project_id', filter.projectId);
    addEqual(where, binder, 'r.mr_iid', filter.mrIid);
    addEqual(where, binder, 'r.verdict', filter.verdict);
    addFindingExists(where, binder, filter);
    const limit = binder.add(resolveLimit(filter.limit));

    const sql = `
      SELECT r.project_id AS project_id, r.mr_iid AS mr_iid, r.head_sha AS head_sha,
             r.prompt_version AS prompt_version, r.partition_version AS partition_version,
             r.verdict AS verdict, r.summary AS summary, r.created_at AS created_at
      FROM MR_REVIEW r
      ${whereSql(where)}
      ORDER BY ${REVIEW_ORDER}
      LIMIT ${limit}`;

    const rows = this.db.prepare(sql).all(...binder.values()) as unknown as ReviewRow[];
    return Promise.resolve(rows.map((row) => mapReview(row)));
  }

  getReview(
    key: ReviewLookup,
  ): Promise<{ review: StoredReview; findings: StoredFinding[] } | undefined> {
    const row = this.db
      .prepare(
        `SELECT project_id, mr_iid, head_sha, prompt_version, partition_version,
                verdict, summary, created_at
         FROM MR_REVIEW
         WHERE project_id = ? AND mr_iid = ? AND head_sha = ?
           AND prompt_version = ? AND partition_version = ?`,
      )
      .get(
        key.projectId,
        key.mrIid,
        key.headSha,
        key.promptVersion,
        key.partitionVersion,
      ) as unknown as ReviewRow | undefined;

    if (!row)
      return Promise.resolve(undefined);

    const findings = this.db
      .prepare(
        `SELECT project_id, mr_iid, head_sha, prompt_version, partition_version,
                fingerprint, severity, category, file_path, message, line_start, line_end
         FROM FINDING_RECORD
         WHERE project_id = ? AND mr_iid = ? AND head_sha = ?
           AND prompt_version = ? AND partition_version = ?
         ORDER BY fingerprint ASC`,
      )
      .all(
        key.projectId,
        key.mrIid,
        key.headSha,
        key.promptVersion,
        key.partitionVersion,
      ) as unknown as FindingRow[];

    return Promise.resolve({
      review: mapReview(row),
      findings: findings.map((finding) => mapFinding(finding)),
    });
  }

  listFindings(filter: ReviewStatusFilter): Promise<StoredFinding[]> {
    const binder = createBinder();
    const where: string[] = [];
    addEqual(where, binder, 'f.project_id', filter.projectId);
    addEqual(where, binder, 'f.mr_iid', filter.mrIid);
    addEqual(where, binder, 'r.verdict', filter.verdict);
    addEqual(where, binder, 'f.severity', filter.severity);
    addEqual(where, binder, 'f.category', filter.category);
    const limit = binder.add(resolveLimit(filter.limit));

    const sql = `
      SELECT f.project_id AS project_id, f.mr_iid AS mr_iid, f.head_sha AS head_sha,
             f.prompt_version AS prompt_version, f.partition_version AS partition_version,
             f.fingerprint AS fingerprint, f.severity AS severity, f.category AS category,
             f.file_path AS file_path, f.message AS message,
             f.line_start AS line_start, f.line_end AS line_end
      FROM FINDING_RECORD f
      INNER JOIN MR_REVIEW r
        ON f.project_id = r.project_id
       AND f.mr_iid = r.mr_iid
       AND f.head_sha = r.head_sha
       AND f.prompt_version = r.prompt_version
       AND f.partition_version = r.partition_version
      ${whereSql(where)}
      ORDER BY ${REVIEW_ORDER}, f.fingerprint ASC
      LIMIT ${limit}`;

    const rows = this.db.prepare(sql).all(...binder.values()) as unknown as FindingRow[];
    return Promise.resolve(rows.map((row) => mapFinding(row)));
  }

  listIgnores(
    filter: Pick<ReviewStatusFilter, 'projectId' | 'mrIid' | 'limit'>,
  ): Promise<StoredIgnore[]> {
    const binder = createBinder();
    const where: string[] = [];
    addEqual(where, binder, 'i.project_id', filter.projectId);
    addEqual(where, binder, 'i.mr_iid', filter.mrIid);
    const limit = binder.add(resolveLimit(filter.limit));

    const sql = `
      SELECT i.project_id AS project_id, i.mr_iid AS mr_iid,
             i.fingerprint AS fingerprint, i.created_at AS created_at
      FROM MR_IGNORE i
      ${whereSql(where)}
      ORDER BY i.created_at DESC, i.project_id ASC, i.mr_iid ASC, i.fingerprint ASC
      LIMIT ${limit}`;

    const rows = this.db.prepare(sql).all(...binder.values()) as unknown as IgnoreRow[];
    return Promise.resolve(rows.map((row) => mapIgnore(row)));
  }
}

/** Default 50; values outside 1..100 clamp to that range. Non-finite values use the default. */
function resolveLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit))
    return DEFAULT_LIMIT;
  return Math.min(MAX_LIMIT, Math.max(MIN_LIMIT, Math.trunc(limit)));
}

function createBinder(): Binder {
  const values: SQLInputValue[] = [];
  return {
    add(value: SQLInputValue): string {
      values.push(value);
      return '?';
    },
    values(): SQLInputValue[] {
      return values;
    },
  };
}

function addEqual(
  where: string[],
  binder: Binder,
  column: string,
  value: string | number | undefined,
): void {
  if (value === undefined)
    return;
  where.push(`${column} = ${binder.add(value)}`);
}

/**
 * Severity and category live on findings. Match them on one finding so a review
 * with several findings is still returned once.
 */
function addFindingExists(where: string[], binder: Binder, filter: ReviewStatusFilter): void {
  const matched: string[] = [];
  if (filter.severity !== undefined)
    matched.push(`f.severity = ${binder.add(filter.severity)}`);
  if (filter.category !== undefined)
    matched.push(`f.category = ${binder.add(filter.category)}`);
  if (matched.length === 0)
    return;

  where.push(
    `EXISTS (
      SELECT 1 FROM FINDING_RECORD f
      WHERE f.project_id = r.project_id
        AND f.mr_iid = r.mr_iid
        AND f.head_sha = r.head_sha
        AND f.prompt_version = r.prompt_version
        AND f.partition_version = r.partition_version
        AND ${matched.join(' AND ')}
    )`,
  );
}

function whereSql(where: readonly string[]): string {
  if (where.length === 0)
    return '';
  return `WHERE ${where.join(' AND ')}`;
}

function mapReview(row: ReviewRow): StoredReview {
  return {
    projectId: row.project_id,
    mrIid: row.mr_iid,
    headSha: row.head_sha,
    promptVersion: row.prompt_version,
    partitionVersion: row.partition_version,
    verdict: row.verdict,
    summary: row.summary,
    createdAt: row.created_at,
  };
}

function mapFinding(row: FindingRow): StoredFinding {
  return {
    projectId: row.project_id,
    mrIid: row.mr_iid,
    headSha: row.head_sha,
    promptVersion: row.prompt_version,
    partitionVersion: row.partition_version,
    fingerprint: row.fingerprint,
    severity: row.severity,
    category: row.category,
    filePath: row.file_path,
    message: row.message,
    lineStart: row.line_start,
    lineEnd: row.line_end,
  };
}

function mapIgnore(row: IgnoreRow): StoredIgnore {
  return {
    projectId: row.project_id,
    mrIid: row.mr_iid,
    fingerprint: row.fingerprint,
    createdAt: row.created_at,
  };
}
