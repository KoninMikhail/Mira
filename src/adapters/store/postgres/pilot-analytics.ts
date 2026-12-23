import type { ReportWindow } from '../../../core/analytics/report-window.ts';
import type { Dataset, PilotEvent, ReportRow } from '../../../core/analytics/types.ts';
import { REPORT_QUERIES } from './pilot-queries.ts';
import type { PgPoolLike } from './types.ts';

export class PilotAnalytics {
  private readonly pool: PgPoolLike;
  readonly projects: string[];
  constructor(pool: PgPoolLike, projects: string[]) {
    this.pool = pool;
    this.projects = projects;
  }

  async initialize(): Promise<void> {
    // Both core roles may enable the pilot on the same deployment.
    await this.pool.query(`DO $$
      BEGIN
        PERFORM pg_advisory_xact_lock(187931025);
        CREATE TABLE IF NOT EXISTS pilot_project (
          project text PRIMARY KEY, since timestamptz NOT NULL DEFAULT now());
        CREATE TABLE IF NOT EXISTS pilot_event (
          project text NOT NULL REFERENCES pilot_project, mr integer NOT NULL,
          kind text NOT NULL, key text NOT NULL, at timestamptz NOT NULL,
          actor text, name text,
          assessment text CHECK (assessment IS NULL OR (kind='finding' AND assessment IN ('mira_first','human_first','not_confirmed'))),
          PRIMARY KEY (project, mr, kind, key));
        CREATE INDEX IF NOT EXISTS pilot_period ON pilot_event(project,kind,at);
        CREATE INDEX IF NOT EXISTS pilot_actor ON pilot_event(project,actor,kind,at);
      END $$`);
    await this.pool.query(
      `INSERT INTO pilot_project(project) SELECT unnest($1::text[]) ON CONFLICT DO NOTHING`,
      [this.projects],
    );
  }

  async record(project: string, mr: number, facts: PilotEvent[]): Promise<void> {
    if (facts.length === 0 || !this.projects.includes(project))
      return;
    await this.pool.query(
      `INSERT INTO pilot_event(project,mr,kind,key,at,actor,name)
      SELECT $1,$2,e.kind,e.key,e.at,e.actor,e.name FROM jsonb_to_recordset($3::jsonb)
        AS e(kind text,key text,at timestamptz,actor text,name text)
      ON CONFLICT DO NOTHING`,
      [project, mr, JSON.stringify(facts)],
    );
  }

  async rows(
    dataset: Dataset,
    windows: ReportWindow[],
    project: string | null,
    at: Date,
  ): Promise<ReportRow[]> {
    const projects = project === null
      ? this.projects
      : this.projects.filter((p) => p === project);
    const result = await this.pool.query<ReportRow>(`${REPORT_QUERIES[dataset]} LIMIT 50001`, [
      JSON.stringify(windows),
      projects,
      at.toISOString(),
    ]);
    if (result.rows.length > 50000)
      throw new RangeError('Report exceeds 50000 rows');
    return result.rows;
  }
}
