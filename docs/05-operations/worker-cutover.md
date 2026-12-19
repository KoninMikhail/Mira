# Worker cutover runbook

> **Status:** cutover complete (core Phase 1). Sections 2–7 are historical: `MIRA_EXECUTION` modes no longer exist and full rollback to inline
> is not possible. Rollback = worker image tag (§8). §9 and §10 stay valid.

This runbook moves pilot projects from the inline review path to the worker, and rolls that change back without leaving a command stranded. It is for an operator with shell access to the production host. Change env, restart services, then verify with the queries below.

## 1. Conventions

```bash
COMPOSE="docker compose -f deploy/docker-compose.prod.yml"
PSQL="$COMPOSE exec -T postgres psql -U mira -d mira -v ON_ERROR_STOP=1"
LOGS="$COMPOSE logs --no-color --no-log-prefix"
```

`-U mira -d mira` are the compose defaults (`POSTGRES_USER`, `POSTGRES_DB`). Change them if `deploy/.env` overrides them.

Queue names use the prefix `mira` (`MIRA_QUEUE_PREFIX`). Replace it if the deployment sets another prefix.

Every SQL block is saved to a file and run as `$PSQL -f - < file.sql`.

## 2. Variables

Set these on **both** `api` and `orchestrator`.

| Variable | Meaning |
| --- | --- |
| `MIRA_EXECUTION` | `inline` / `shadow` / `worker` |
| `MIRA_EXECUTION_PROJECTS` | Comma list of project ids. **Empty = all projects.** |
| `MIRA_PUBLISHER` | Where review and assistant output is written (`log` or `gitlab`) |
| `MIRA_WORKER_DEFAULT_MODEL` | Model used when a project policy does not set one |

> **Warning:** Never empty `MIRA_EXECUTION_PROJECTS` to remove the last pilot. Empty means every project. Use the full rollback (§7).

## 3. Shadow on pilot projects

1. Set `MIRA_EXECUTION=shadow` and `MIRA_EXECUTION_PROJECTS=<pilots>` for `api` and `orchestrator`.
2. Restart those two services: `$COMPOSE up -d api orchestrator`.
3. Confirm the orchestrator logged shadow mode and the pilot list:

```bash
$LOGS --since 10m orchestrator | jq -cR 'fromjson? | select(.msg == "execution.mode" or .msg == "worker_bridge.open")'
```

The `execution.mode` line shows `mode: "shadow"` and the pilot list.

4. Confirm the worker is up: `$COMPOSE ps worker` → `running`.

## 4. Parity report

Run P1, P2, and P3, then the log cross-check. Save each SQL block to its own file and run `$PSQL -f - < file.sql`.

P1 — shadow reviews per project. Read `compared` as G1, `worker_failed / shadow_reviews` as G2, `verdict_match_rate` as G3, and `worker_findings / inline_findings` as G4. `mean_jaccard` is informational only (fingerprints hash the exact finding message, so two model runs rarely match).

```sql
WITH s AS (
  SELECT project_id, status,
         shadow_inline->>'verdict' AS iv,
         shadow_worker->>'verdict' AS wv,
         COALESCE(jsonb_array_length(shadow_inline->'fingerprints'), 0) AS ni,
         COALESCE(jsonb_array_length(shadow_worker->'fingerprints'), 0) AS nw,
         (SELECT count(*)
            FROM jsonb_array_elements_text(COALESCE(shadow_inline->'fingerprints', '[]'::jsonb)) AS i(fp)
           WHERE COALESCE(shadow_worker->'fingerprints', '[]'::jsonb) ? i.fp) AS nboth
    FROM worker_command
   WHERE kind = 'review' AND command_id LIKE 'shadow:%'
     AND created_at >= now() - interval '14 days'
)
SELECT project_id,
       count(*) AS shadow_reviews,
       count(*) FILTER (WHERE status = 'succeeded' AND iv IS NOT NULL) AS compared,
       count(*) FILTER (WHERE status IN ('failed', 'expired')) AS worker_failed,
       count(*) FILTER (WHERE status IN ('dispatched', 'retry-wait')) AS pending,
       round(avg(CASE WHEN iv = wv THEN 1 ELSE 0 END) FILTER (WHERE status = 'succeeded' AND iv IS NOT NULL), 3) AS verdict_match_rate,
       sum(ni) FILTER (WHERE status = 'succeeded' AND iv IS NOT NULL) AS inline_findings,
       sum(nw) FILTER (WHERE status = 'succeeded' AND iv IS NOT NULL) AS worker_findings,
       round(avg(CASE WHEN ni + nw = 0 THEN 1.0 ELSE nboth::numeric / (ni + nw - nboth) END)
             FILTER (WHERE status = 'succeeded' AND iv IS NOT NULL), 3) AS mean_jaccard
  FROM s
 GROUP BY project_id
 ORDER BY project_id;
```

P2 — state of all commands in the last 14 days. Use it to see what is still open before a switch or a rollback.

```sql
SELECT kind, status, count(*) AS n
  FROM worker_command
 WHERE created_at >= now() - interval '14 days'
 GROUP BY kind, status
 ORDER BY kind, status;
```

P3 — shadow describe and reply. `succeeded / total` is G6. `empty_text` counts succeeded rows whose worker text length is 0.

```sql
SELECT kind,
       count(*) AS total,
       count(*) FILTER (WHERE status = 'succeeded') AS succeeded,
       count(*) FILTER (WHERE status = 'succeeded' AND COALESCE((shadow_worker->>'textLength')::int, 0) = 0) AS empty_text
  FROM worker_command
 WHERE kind IN ('describe', 'reply') AND command_id LIKE 'shadow:%'
   AND created_at >= now() - interval '14 days'
 GROUP BY kind;
```

Log cross-check. The second command should print nothing (G5). `mira.worker.dead` has `0` messages. `mira.core.results` is `0` or close to it.

```bash
$LOGS --since 336h orchestrator \
  | jq -cR 'fromjson? | select(.msg == "shadow.compare")' \
  | jq -s 'unique_by(.command_id) | {pairs: length, verdict_match_rate: (if length == 0 then null else ([.[] | select(.verdict_match)] | length) / length end)}'
$LOGS --since 336h orchestrator api \
  | jq -cR 'fromjson? | select(.msg == "worker.prompt_revision_mismatch" or .msg == "result.malformed" or .msg == "result.handle_failed") | .msg' \
  | sort | uniq -c
$COMPOSE exec rabbitmq rabbitmqctl list_queues name messages consumers
```

## 5. Parity gates

Thresholds below are the defaults. Plan 07-02 Task 3 confirms or changes them before the switch.

| ID | Gate (per pilot project, shadow period) | Default (pending decision) |
| --- | --- | --- |
| G1 | Compared shadow review pairs, over at least 5 calendar days | ≥ 30 |
| G2 | Worker failure rate on shadow reviews (`failed` + `expired`) / all shadow reviews | ≤ 5 % |
| G3 | Verdict match rate over compared pairs | ≥ 0.75 |
| G4 | Finding volume ratio: Σ worker fingerprints / Σ inline fingerprints over compared pairs | 0.67 … 1.5 |
| G5 | `worker.prompt_revision_mismatch`, `result.malformed`, messages in `${prefix}.worker.dead`, stuck rows | all 0 |
| G6 | Shadow `describe` + `reply`: succeeded / all | ≥ 95 % |

## 6. Switch pilots to the worker

1. Set `MIRA_EXECUTION=worker` on `api` and `orchestrator`. Keep the same `MIRA_EXECUTION_PROJECTS`.
2. `$COMPOSE up -d api orchestrator`.
3. Verify the `execution.mode` log shows `worker`.
4. Trigger one review on a pilot MR. Within the review deadline (15 min) the newest non-shadow row is `succeeded`, and the MR has one Mira summary note:

```sql
SELECT command_id, status FROM worker_command WHERE command_id NOT LIKE 'shadow:%' ORDER BY created_at DESC LIMIT 5;
```

## 7. Full rollback to inline

Use this when the worker is down, or when worker output must stop now.

1. Set `MIRA_EXECUTION=inline` on `api` and `orchestrator`. Keep `MIRA_EXECUTION_PROJECTS` as it is; it is ignored in `inline`.
2. `$COMPOSE up -d api` (first), then `$COMPOSE up -d orchestrator`.
3. Verify the orchestrator abandoned open commands and did not fail the step:

```bash
$LOGS --since 10m orchestrator | jq -cR 'fromjson? | select(.msg | startswith("worker.abandon"))'
```

Expect one `worker.abandon.done` with `reviews`, `notes`, and `shadow` counts, and no `worker.abandon.failed`.

4. Verify no open rows:

```sql
SELECT count(*) FROM worker_command WHERE status IN ('dispatched', 'retry-wait');
```

The count is `0`.

5. Follow up abandoned notes by hand, or ask the authors to repeat the request:

```sql
SELECT command_id, project_id, mr_iid, meta->>'noteId' AS note_id
  FROM worker_command
 WHERE kind IN ('describe', 'reply')
   AND last_failure->>'message' LIKE 'abandoned:%'
   AND updated_at >= now() - interval '1 hour';
```

6. Optional, to stop wasted model calls: `$COMPOSE stop worker` or `$COMPOSE exec rabbitmq rabbitmqctl purge_queue mira.worker.route.default`. Results that still arrive stay in `mira.core.results` and are dropped as duplicates the next time worker mode is enabled.

At an inline start with `MIRA_STORE=postgres`, the orchestrator marks every open command (`dispatched` or `retry-wait`) as `failed` and re-enqueues each abandoned non-shadow review as a legacy review job. A worker result that arrives later for an abandoned command is never published: the result handler treats the terminal row as a duplicate.

## 8. Worker-only rollback (image tag)

Use this for a worker bug while core stays healthy.

1. Point the `worker` service at the previous image tag in the deployment (the compose file or the deploy tool).
2. `$COMPOSE up -d worker`.

Commands not yet acked are redelivered to the new worker. Verify with P2 that `dispatched` rows drain. Core keeps `MIRA_EXECUTION=worker`. Nothing is abandoned.

## 9. Soak checks

Replace the timestamp in S3 and L1 with the soak start. Read S1 as stuck rows (gate S1 expects none). D1 is duplicate publications for one automatic review key (expected zero rows; gate S2). S3 is the terminal-failure rate (gate S3). L1 is latency per kind, used for the OD-3 queue decision. Also repeat the §4 log cross-check and read queue depths (`mira.core.results` and `mira.worker.dead` should be 0 at the end of the window, gate S4).

S1 — stuck rows:

```sql
SELECT command_id, kind, status, attempt, deadline_at, due_at
  FROM worker_command
 WHERE status IN ('dispatched', 'retry-wait')
   AND COALESCE(due_at, deadline_at) < now() - interval '1 hour'
 ORDER BY created_at;
```

D1 — duplicate publications for one automatic review key; expected zero rows:

```sql
SELECT project_id, mr_iid, head_sha, meta->'reviewKey'->>'promptVersion' AS prompt_version, count(*) AS published
  FROM worker_command
 WHERE kind = 'review' AND command_id NOT LIKE 'shadow:%'
   AND status IN ('succeeded', 'failed', 'expired')
   AND COALESCE(last_failure->>'message', '') NOT LIKE 'abandoned:%'
   AND COALESCE(meta->>'trigger', '') NOT IN ('chatops', 'manual')
   AND created_at >= now() - interval '14 days'
 GROUP BY 1, 2, 3, 4
HAVING count(*) > 1;
```

S3 — terminal failures; replace the date with the soak start:

```sql
SELECT count(*) FILTER (WHERE status IN ('failed', 'expired')
                          AND COALESCE(last_failure->>'message', '') NOT LIKE 'abandoned:%') AS terminal_failures,
       count(*) AS total
  FROM worker_command
 WHERE command_id NOT LIKE 'shadow:%' AND created_at >= TIMESTAMPTZ '2027-01-01 00:00:00+03';
```

L1 — latency per kind, for OD-3; same date:

```sql
SELECT kind, count(*) AS n,
       round(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM updated_at - created_at))::numeric, 1) AS p50_s,
       round(percentile_cont(0.95) WITHIN GROUP (ORDER BY extract(epoch FROM updated_at - created_at))::numeric, 1) AS p95_s
  FROM worker_command
 WHERE status = 'succeeded' AND command_id NOT LIKE 'shadow:%'
   AND created_at >= TIMESTAMPTZ '2027-01-01 00:00:00+03'
 GROUP BY kind;
```

| ID | Gate | Default (pending decision) |
| --- | --- | --- |
| S0 | Window | ≥ 10 calendar days and ≥ 50 worker reviews and ≥ 10 assistant commands |
| S1 | Stuck rows (open past `deadline_at` + 1 h) | 0 |
| S2 | Duplicate publications (SQL D1 returns rows; human spot-check of 10 MRs finds two summaries for one head) | 0 |
| S3 | Terminal failures (`failed` + `expired`, non-shadow) / all non-shadow commands | ≤ 5 % |
| S4 | `${prefix}.core.results` and `${prefix}.worker.dead` depth at the end of the window | 0 |
| S5 | Rollback rehearsal (07-02 Task 5) passed | yes |

## 10. Troubleshooting

| Symptom | Query / command | Action |
| --- | --- | --- |
| Stuck rows in S1 | `$COMPOSE ps worker` and the worker log for `command.finished` | Restart the worker |
| Messages in `mira.worker.dead` | `rabbitmqctl list_queues` and the worker log for the contract error | Do not requeue by hand |
| `result.handle_failed` repeating | GitLab write errors in the orchestrator log | Fix the token (`/admin/secrets`); the consumer retries by itself |
| `dispatch.bus_failed` | RabbitMQ health | Rows stay `dispatched` and the sweeper retries after `deadline + MIRA_WORKER_GRACE_MS` |

## See also

- [deployment.md](./deployment.md)
- [observability.md](./observability.md)
- [environment.md](../03-reference/environment.md)
- [worker-layer.md](../04-architecture/worker-layer.md)
