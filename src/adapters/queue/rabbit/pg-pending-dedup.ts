/**
 * Dedup table in Postgres so api and orchestrator containers share one claim
 * set. The table is created on open.
 */
import type { DedupDb } from './dedup-db.ts';
import type { PendingDedup } from './types.ts';

export class PgPendingDedup implements PendingDedup {
  readonly #db: DedupDb;

  private constructor(db: DedupDb) {
    this.#db = db;
  }

  static async open(db: DedupDb): Promise<PgPendingDedup> {
    await db.query(
      `CREATE TABLE IF NOT EXISTS mira_queue_pending (
         job_key text PRIMARY KEY
       )`,
    );
    return new PgPendingDedup(db);
  }

  async claim(key: string): Promise<boolean> {
    const result = await this.#db.query(
      `INSERT INTO mira_queue_pending (job_key) VALUES ($1) ON CONFLICT DO NOTHING`,
      [postgresText(key)],
    );
    return result.rowCount === 1;
  }

  async release(key: string): Promise<void> {
    await this.#db.query(`DELETE FROM mira_queue_pending WHERE job_key = $1`, [postgresText(key)]);
  }
}

/**
 * Job keys use NUL as a separator. Postgres `text` rejects that byte, so the
 * stored value is base64url of the same bytes. The encoding is injective.
 */
function postgresText(key: string): string {
  return Buffer.from(key, 'utf8').toString('base64url');
}
