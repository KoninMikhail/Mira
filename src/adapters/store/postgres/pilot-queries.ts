import { pilotOperationsSql } from './pilot-operations-sql.ts';

// Restrict every fact set to the authorized project list before joining dimensions.
const BASE = `WITH periods AS (
  SELECT * FROM jsonb_to_recordset($1::jsonb) AS w(start_at timestamptz,end_at timestamptz,partial boolean)
), windows AS (
  SELECT w.*,p.project,p.since,p.queue_since,least(w.end_at,$3::timestamptz) AS until
  FROM periods w CROSS JOIN pilot_project p WHERE p.project=ANY($2::text[])
), events AS NOT MATERIALIZED (
  SELECT * FROM pilot_event WHERE project=ANY($2::text[]) AND at <= $3::timestamptz
), exposures AS (
  SELECT a.project,a.mr,o.actor,min(a.at) AS at FROM events a
  JOIN events o ON (o.project,o.mr,o.kind)=(a.project,a.mr,'owner')
  WHERE a.kind='auto' GROUP BY a.project,a.mr,o.actor
), first_finding AS (
  SELECT project,mr,min(at) AS at FROM events WHERE kind='finding' GROUP BY project,mr
), followups AS (
  SELECT f.*,o.actor AS owner, p.at AS pushed_at,p.actor,p.name
  FROM first_finding f LEFT JOIN events o ON (o.project,o.mr,o.kind)=(f.project,f.mr,'owner')
  LEFT JOIN events p ON (p.project,p.mr,p.kind)=(f.project,f.mr,'push')
    AND p.at>f.at AND p.at<=f.at+interval '168 hours'
    AND NOT EXISTS (SELECT 1 FROM events c WHERE (c.project,c.mr,c.kind)=(f.project,f.mr,'closed')
      AND c.at>=f.at AND c.at<=p.at)
)`;

const START = `to_char(w.start_at AT TIME ZONE 'UTC','YYYY-MM-DD') AS period_start`;
const BY_PERIOD = `
SELECT ${START},to_char(w.end_at AT TIME ZONE 'UTC','YYYY-MM-DD') AS period_end,w.project,
  CASE WHEN w.until<=w.since THEN 'no_data'
       WHEN w.partial OR w.start_at<w.since THEN 'partial' ELSE 'complete' END AS period_status,
  CASE WHEN w.until>w.since THEN r.reviewed_mrs END AS reviewed_mrs,
  CASE WHEN w.until>w.since THEN r.eligible_mrs END AS eligible_mrs,
  CASE WHEN w.until>w.since THEN r.covered_mrs END AS covered_mrs,
  CASE WHEN w.until>w.since THEN h.people END AS active_people,
  CASE WHEN w.until>w.since THEN h.calls END AS calls,
  round(100.0*h.top_calls/nullif(h.calls,0),1)::float8 AS top_caller_pct,
  CASE WHEN w.until>w.since THEN e.exposed END AS exposed_authors,
  CASE WHEN w.until>w.since THEN v.returned END AS returning_authors,
  round(100.0*v.returned/nullif(e.exposed,0),1)::float8 AS returning_pct,
  CASE WHEN w.until>w.since THEN f.findings END AS findings,
  CASE WHEN w.until>w.since THEN f.assessed END AS assessed,
  CASE WHEN w.until>w.since THEN f.mira_first END AS mira_first,
  CASE WHEN w.until>w.since THEN f.human_first END AS human_first,
  round(100.0*f.mira_first/nullif(f.mira_first+f.human_first,0),1)::float8 AS mira_first_pct,
  CASE WHEN w.until>w.since THEN u.updated_mrs END AS updated_mrs,
  CASE WHEN w.until>w.since THEN u.authors END AS authors_updated_own_mr,
  CASE WHEN w.until>w.since THEN u.pending END AS pending_followups
FROM windows w
CROSS JOIN LATERAL (
  SELECT count(DISTINCT a.mr) FILTER (WHERE a.kind IN ('auto','explicit'))::int AS reviewed_mrs,
    count(DISTINCT a.mr) FILTER (WHERE a.kind='eligible')::int AS eligible_mrs,
    count(DISTINCT a.mr) FILTER (WHERE a.kind='eligible' AND EXISTS (
      SELECT 1 FROM events b WHERE b.project=a.project AND b.mr=a.mr AND b.kind IN ('auto','explicit')
      AND b.at>=a.at AND b.at<w.until AND NOT EXISTS (SELECT 1 FROM events c
        WHERE (c.project,c.mr,c.kind)=(a.project,a.mr,'closed') AND c.at BETWEEN a.at AND b.at)
    ))::int AS covered_mrs
  FROM events a WHERE a.project=w.project AND a.at>=greatest(w.start_at,w.since) AND a.at<w.until
) r
CROSS JOIN LATERAL (
  SELECT count(*)::int AS people,coalesce(sum(n),0)::int AS calls,max(n) AS top_calls FROM (
    SELECT count(*) AS n FROM events a WHERE a.project=w.project AND a.kind='call'
    AND a.at>=greatest(w.start_at,w.since) AND a.at<w.until GROUP BY a.actor
  ) calls
) h
CROSS JOIN LATERAL (
  SELECT count(DISTINCT actor)::int AS exposed FROM exposures a WHERE a.project=w.project AND a.at<w.until AND a.at>=w.since
) e
CROSS JOIN LATERAL (
  SELECT count(DISTINCT c.actor)::int AS returned FROM events c WHERE c.project=w.project
  AND c.kind='call' AND c.at>=greatest(w.start_at,w.since) AND c.at<w.until AND EXISTS (
    SELECT 1 FROM exposures a WHERE a.project=c.project AND a.actor=c.actor AND a.at<c.at AND a.at>=w.since AND a.mr<>c.mr)
) v
CROSS JOIN LATERAL (
  SELECT count(*)::int AS findings,count(assessment)::int AS assessed,
    count(*) FILTER (WHERE assessment='mira_first')::int AS mira_first,
    count(*) FILTER (WHERE assessment='human_first')::int AS human_first
  FROM events a WHERE a.project=w.project AND a.kind='finding' AND a.at>=greatest(w.start_at,w.since) AND a.at<w.until
) f
CROSS JOIN LATERAL (
  SELECT count(DISTINCT mr) FILTER (WHERE pushed_at IS NOT NULL)::int AS updated_mrs,
    count(DISTINCT owner) FILTER (WHERE actor=owner)::int AS authors,
    count(DISTINCT mr) FILTER (WHERE at+interval '168 hours'>$3::timestamptz AND NOT EXISTS (
      SELECT 1 FROM events c WHERE (c.project,c.mr,c.kind)=(a.project,a.mr,'closed') AND c.at>=a.at
    ))::int AS pending
  FROM followups a WHERE a.project=w.project AND a.at>=greatest(w.start_at,w.since) AND a.at<w.until
) u
`;

const TRENDS = `${BASE}, metrics AS (${BY_PERIOD}), ops AS (${pilotOperationsSql(true)})
  SELECT *,${['returning_pct', 'top_caller_pct', 'mira_first_pct']
    .map(
      (col) =>
        `CASE WHEN period_status='complete' AND lag(period_status) OVER prev='complete'
     THEN round((${col}-lag(${col}) OVER prev)::numeric,1)::float8 END AS ${col}_delta_pp`,
    )
    .join(',')}
  FROM metrics JOIN ops USING (period_start,project)
  WINDOW prev AS (PARTITION BY project ORDER BY period_start) ORDER BY period_start,project`;

export const REPORT_QUERIES = {
  trends: TRENDS,
  summary: `${BASE}, metrics AS (${BY_PERIOD}), ops AS (${pilotOperationsSql(false)}), adoption AS (
    SELECT period_start,period_end,count(*)::int AS configured_projects,
    count(reviewed_mrs)::int AS observed_projects,
    CASE WHEN count(reviewed_mrs)>0 THEN count(*) FILTER (WHERE reviewed_mrs>0)::int END AS active_projects,
    sum(reviewed_mrs)::int AS reviewed_mrs,
    CASE WHEN bool_and(period_status='complete') THEN 'complete'
      WHEN bool_and(period_status='no_data') THEN 'no_data' ELSE 'partial' END AS period_status
    FROM metrics GROUP BY period_start,period_end)
    SELECT * FROM adoption JOIN ops USING (period_start) ORDER BY period_start`,
  findings: `${BASE} SELECT ${START},w.project,a.mr,a.key AS fingerprint,
    to_char(a.at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') AS first_published_at,a.assessment
    FROM windows w JOIN events a ON a.project=w.project AND a.kind='finding'
    AND a.at>=greatest(w.start_at,w.since) AND a.at<w.until ORDER BY w.start_at,w.project,a.mr,a.key`,
  participants: `${BASE} SELECT DISTINCT ON (w.start_at,w.project,a.mr,a.actor)
    ${START},w.project,a.mr,a.owner AS mr_author_id,a.actor AS updater_id,a.name AS updater_username,
    (a.actor=a.owner) AS own_mr,
    to_char(a.at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') AS first_finding_at,
    to_char(a.pushed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') AS updated_at
    FROM windows w JOIN followups a ON a.project=w.project AND a.at>=greatest(w.start_at,w.since) AND a.at<w.until
    WHERE a.pushed_at IS NOT NULL ORDER BY w.start_at,w.project,a.mr,a.actor,a.pushed_at`,
};
