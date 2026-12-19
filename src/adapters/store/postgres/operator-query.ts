/**
 * Read recorded reviews, findings, and ignores from the Postgres state store.
 * Migrates like `PostgresStateStore`. Does not record reviews.
 */
import type {
  ReviewStatusFilter,
  ReviewStatusQuery,
  StoredFinding,
  StoredIgnore,
  StoredReview,
} from '../../../core/operator/index.ts';
import { migratePostgres } from './schema.ts';
import type { PgPoolLike, PostgresStateStoreOptions } from './types.ts';

const DEFAULT_LIMIT = 50;
const MIN_LIMIT = 1;
const MAX_LIMIT = 100;

const REVIEW_ORDER =
  'r.created_at DESC, r.project_id ASC, r.mr_iid ASC, r.head_sha ASC, r.prompt_version ASC, r.partition_version ASC';

interface Binder {
  add(value: unknown): string;
  values(): unknown[];
}

interface ReviewRow {
  project_id: string;
  mr_iid: number;
  head_sha: string;
  prompt_version: string;
  partition_version: string;
  verdict: string;
  summary: string;
  created_at: string | Date;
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
  created_at: string | Date;
}

type ReviewLookup = Parameters<ReviewStatusQuery['getReview']>[0];

/** `ReviewStatusQuery` over the same pool `PostgresStateStore` uses. */
export class PostgresReviewStatusQuery implements ReviewStatusQuery {
  private readonly pool: PgPoolLike;
  private migrationPromise: Promise<void> | undefined;

  constructor(options: PostgresStateStoreOptions) {
    this.pool = options.pool;
  }

  private ensureMigrated(): Promise<void> {
    this.migrationPromise ??= migratePostgres(this.pool);
    return this.migrationPromise;
  }

  async listReviews(filter: ReviewStatusFilter): Promise<StoredReview[]> {
    await this.ensureMigrated();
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
      FROM mr_review r
      ${whereSql(where)}
      ORDER BY ${REVIEW_ORDER}
      LIMIT ${limit}`;

    const result = await this.pool.query<ReviewRow>(sql, binder.values());
    return result.rows.map((row) => mapReview(row));
  }

  async getReview(
    key: ReviewLookup,
  ): Promise<{ review: StoredReview; findings: StoredFinding[] } | undefined> {
    await this.ensureMigrated();
    const review = await this.pool.query<ReviewRow>(
      `SELECT project_id, mr_iid, head_sha, prompt_version, partition_version,
              verdict, summary, created_at
       FROM mr_review
       WHERE project_id = $1 AND mr_iid = $2 AND head_sha = $3
         AND prompt_version = $4 AND partition_version = $5`,
      [key.projectId, key.mrIid, key.headSha, key.promptVersion, key.partitionVersion],
    );
    const row = review.rows[0];
    if (!row)
      return undefined;

    const findings = await this.pool.query<FindingRow>(
      `SELECT project_id, mr_iid, head_sha, prompt_version, partition_version,
              fingerprint, severity, category, file_path, message, line_start, line_end
       FROM finding_record
       WHERE project_id = $1 AND mr_iid = $2 AND head_sha = $3
         AND prompt_version = $4 AND partition_version = $5
       ORDER BY fingerprint ASC`,
      [key.projectId, key.mrIid, key.headSha, key.promptVersion, key.partitionVersion],
    );

    return {
      review: mapReview(row),
      findings: findings.rows.map((finding) => mapFinding(finding)),
    };
  }

  async listFindings(filter: ReviewStatusFilter): Promise<StoredFinding[]> {
    await this.ensureMigrated();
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
      FROM finding_record f
      INNER JOIN mr_review r
        ON f.project_id = r.project_id
       AND f.mr_iid = r.mr_iid
       AND f.head_sha = r.head_sha
       AND f.prompt_version = r.prompt_version
       AND f.partition_version = r.partition_version
      ${whereSql(where)}
      ORDER BY ${REVIEW_ORDER}, f.fingerprint ASC
      LIMIT ${limit}`;

    const result = await this.pool.query<FindingRow>(sql, binder.values());
    return result.rows.map((row) => mapFinding(row));
  }

  async listIgnores(
    filter: Pick<ReviewStatusFilter, 'projectId' | 'mrIid' | 'limit'>,
  ): Promise<StoredIgnore[]> {
    await this.ensureMigrated();
    const binder = createBinder();
    const where: string[] = [];
    addEqual(where, binder, 'i.project_id', filter.projectId);
    addEqual(where, binder, 'i.mr_iid', filter.mrIid);
    const limit = binder.add(resolveLimit(filter.limit));

    const sql = `
      SELECT i.project_id AS project_id, i.mr_iid AS mr_iid,
             i.fingerprint AS fingerprint, i.created_at AS created_at
      FROM mr_ignore i
      ${whereSql(where)}
      ORDER BY i.created_at DESC, i.project_id ASC, i.mr_iid ASC, i.fingerprint ASC
      LIMIT ${limit}`;

    const result = await this.pool.query<IgnoreRow>(sql, binder.values());
    return result.rows.map((row) => mapIgnore(row));
  }
}

/** Default 50; values outside 1..100 clamp to that range. Non-finite values use the default. */
function resolveLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit))
    return DEFAULT_LIMIT;
  return Math.min(MAX_LIMIT, Math.max(MIN_LIMIT, Math.trunc(limit)));
}

function createBinder(): Binder {
  const values: unknown[] = [];
  return {
    add(value: unknown): string {
      values.push(value);
      return `$${values.length}`;
    },
    values(): unknown[] {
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
      SELECT 1 FROM finding_record f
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

function toIsoTimestamp(value: string | Date): string {
  if (value instanceof Date)
    return value.toISOString();
  return value;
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
    createdAt: toIsoTimestamp(row.created_at),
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
    createdAt: toIsoTimestamp(row.created_at),
  };
}
