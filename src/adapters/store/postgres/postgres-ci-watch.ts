import { randomUUID } from 'node:crypto';

import type { JobKey } from '../../../core/domain/index.ts';
import type { CiClaim, CiWatch, CiWatchStore } from '../../../core/ports/index.ts';
import type { PgPoolLike } from './types.ts';

/**
 * A lease survives a process crash only until its deadline. Webhook wakeups
 * during a lease are retained even if the running check sees an older snapshot.
 */
export class PostgresCiWatch implements CiWatchStore {
  readonly #pool: PgPoolLike;

  constructor(pool: PgPoolLike) {
    this.#pool = pool;
  }

  async forMr(job: JobKey): Promise<CiWatch[]> {
    const result = await this.#pool.query<{ watch: CiWatch }>(
      'SELECT watch FROM mr_ci_watch WHERE project_id=$1 AND mr_iid=$2',
      [job.projectId, job.mrIid],
    );
    return result.rows.map((row) => row.watch);
  }

  async schedule(watch: CiWatch, delayMs: number): Promise<void> {
    const { projectId, mrIid, headSha } = watch.job;
    await this.#pool.query(
      `INSERT INTO mr_ci_watch (project_id,mr_iid,kind,head_sha,watch,due_at)
       VALUES ($1,$2,$3,$4,$5,now() + $6 * interval '1 millisecond')
       ON CONFLICT (project_id,mr_iid,kind) DO UPDATE SET
         head_sha=EXCLUDED.head_sha, watch=EXCLUDED.watch, due_at=EXCLUDED.due_at,
         lease=NULL, leased_until=NULL, notified=false`,
      [projectId, mrIid, watch.kind, headSha, JSON.stringify(watch), delayMs],
    );
  }

  async cancelWait(job: JobKey): Promise<void> {
    await this.#pool.query(
      `DELETE FROM mr_ci_watch WHERE project_id=$1 AND mr_iid=$2 AND head_sha=$3 AND kind='wait'`,
      [job.projectId, job.mrIid, job.headSha],
    );
  }

  async wake(projectId: string, mrIid: number | undefined, sha: string): Promise<void> {
    await this.#pool.query(
      `UPDATE mr_ci_watch SET due_at=now(), notified=true WHERE project_id=$1 AND
       (mr_iid=$2 OR ($2 IS NULL AND head_sha=$3))`,
      [projectId, mrIid ?? null, sha],
    );
  }

  async claim(): Promise<CiClaim | undefined> {
    const result = await this.#pool.query<CiClaim>(
      `WITH candidate AS (
         SELECT project_id,mr_iid,kind FROM mr_ci_watch
         WHERE due_at <= now() AND (leased_until IS NULL OR leased_until < now())
         ORDER BY due_at LIMIT 1 FOR UPDATE SKIP LOCKED
       )
       UPDATE mr_ci_watch w SET lease=$1, leased_until=now()+interval '2 minutes', notified=false
       FROM candidate c WHERE (w.project_id,w.mr_iid,w.kind)=(c.project_id,c.mr_iid,c.kind)
       RETURNING w.watch,w.lease`,
      [randomUUID()],
    );
    return result.rows[0];
  }

  async finish(claim: CiClaim, next?: { watch: CiWatch; delayMs: number }): Promise<void> {
    const { job, kind } = claim.watch;
    const key = [job.projectId, job.mrIid, kind, claim.lease];
    const match = 'WHERE project_id=$1 AND mr_iid=$2 AND kind=$3 AND lease=$4';
    if (!next) {
      await this.#pool.query(`DELETE FROM mr_ci_watch ${match}`, key);
      return;
    }
    await this.#pool.query(
      `UPDATE mr_ci_watch SET watch=$5, head_sha=$7, lease=NULL, leased_until=NULL,
       due_at=CASE WHEN notified THEN now() ELSE now()+$6 * interval '1 millisecond' END ${match}`,
      [...key, JSON.stringify(next.watch), next.delayMs, next.watch.job.headSha],
    );
  }
}
