import { DEFAULT_DEADLINE_MS } from '../../../core/dispatch/constants.ts';

/** Reconstruct an end-of-period backlog, not the current status projected onto past weeks. */
const ROWS = `SELECT w.project,to_char(w.start_at AT TIME ZONE 'UTC','YYYY-MM-DD') AS period_start,
  d.timed,d.seconds,
  CASE WHEN w.until>w.since THEN s.stuck END AS stuck,
  CASE WHEN w.until>w.since THEN s.became_stuck END AS became_stuck,
  greatest(0,extract(epoch FROM w.until-b.since)) AS observed,
  q.job_seconds,q.wait_seconds,q.taken
FROM windows w
CROSS JOIN LATERAL (SELECT greatest(w.start_at,w.since,w.queue_since) AS since) b
CROSS JOIN LATERAL (
  SELECT count(*)::int AS timed,sum(extract(epoch FROM p.at-c.created_at)) AS seconds
  FROM events p JOIN worker_command c
    ON (c.project_id,c.mr_iid,c.command_id)=(p.project,p.mr,p.key) AND c.kind='review'
  WHERE p.project=w.project AND p.kind IN ('auto','explicit') AND p.at>=greatest(w.start_at,w.since)
    AND p.at<w.until AND c.created_at<=p.at
) d
CROSS JOIN LATERAL (
  SELECT count(*) FILTER (WHERE t.closed_at IS NULL OR t.closed_at>=w.until) AS stuck,
    count(*) FILTER (WHERE t.overdue_at>=greatest(w.start_at,w.since)) AS became_stuck
  FROM worker_command c
  CROSS JOIN LATERAL (SELECT c.created_at+interval '${Number(DEFAULT_DEADLINE_MS.review)} milliseconds' AS overdue_at,
    CASE WHEN c.status NOT IN ('dispatched','retry-wait') THEN c.updated_at END AS closed_at) t
  WHERE c.project_id=w.project AND c.kind='review'
    AND t.overdue_at<w.until AND (t.closed_at IS NULL OR t.closed_at>t.overdue_at)
    AND (t.closed_at IS NULL OR t.closed_at>=greatest(w.start_at,w.since))
) s
CROSS JOIN LATERAL (
  SELECT sum(extract(epoch FROM least(w.until,coalesce(q.taken_at,w.until))-greatest(q.admitted_at,b.since))) AS job_seconds,
    sum(extract(epoch FROM q.taken_at-q.admitted_at)) FILTER (WHERE q.taken_at<w.until) AS wait_seconds,
    count(*) FILTER (WHERE q.taken_at<w.until) AS taken
  FROM pilot_queue_span q WHERE q.project=w.project AND w.until>b.since
    AND q.admitted_at<w.until AND (q.taken_at IS NULL OR q.taken_at>=b.since)
) q`;

/** Compute both levels from totals. A portfolio queue depth is a sum, not a mean of project depths. */
export function pilotOperationsSql(perProject: boolean): string {
  const project = perProject
    ? ',project'
    : '';
  return `SELECT period_start${project},
    CASE WHEN count(stuck)>0 THEN sum(timed)::int END AS timed_reviews,
    round(sum(seconds)/nullif(sum(timed),0),3)::float8 AS avg_review_seconds,
    sum(stuck)::int AS stuck_reviews,
    sum(became_stuck)::int AS became_stuck_reviews,
    nullif(max(observed),0)::float8 AS queue_observed_seconds,
    round(coalesce(sum(job_seconds),0)/nullif(max(observed),0),6)::float8 AS avg_queue_depth,
    round(sum(wait_seconds)/nullif(sum(taken),0),3)::float8 AS avg_queue_wait_seconds
    FROM (${ROWS}) op GROUP BY period_start${project}`;
}
