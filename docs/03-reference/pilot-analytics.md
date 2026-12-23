# Pilot analytics

Set `MIRA_ANALYTICS_PROJECTS=group/project,group/other`, a distinct `MIRA_ANALYTICS_TOKEN`,
and `GITLAB_WEBHOOK_SECRET` on both core roles. Use TLS at the existing API ingress.
The projects need MR and note hooks; live publications require `MIRA_PUBLISHER=gitlab`.
No worker changes or historical replay are required. The allowlist scopes collection as well as export.
Open `/analytics`, enter the key and select weekly or monthly trends. The page never saves the key.

## Export

`GET /api/v1/analytics/export`, `Authorization: Bearer <key>`. Both routes return 404 if disabled.

| Parameter | Meaning |
|---|---|
| `grain` | `week` (Monday UTC) or `month`. Defaults: last 12 complete weeks or 6 complete months. `current=1` includes the live period instead of the oldest one. |
| `from`, `to` | Optional pair, ISO dates in UTC, inclusive start, exclusive end. Overrides the preset. Up to two years; `to` may be tomorrow to include today. |
| `project` | Optional exact project path; default is all configured projects. |
| `format` | `xlsx` (default, multi-sheet Excel workbook), `csv` (UTF-8 BOM), `json` (version, generation time and rows). |
| `dataset` | `summary`, `trends` (default for CSV/JSON), `findings`, `participants`. Omitting it for XLSX includes all permitted sheets and report definitions. |

```sh
curl -f -H "Authorization: Bearer $MIRA_ANALYTICS_TOKEN" \
  'https://mira.example/api/v1/analytics/export?grain=week&from=2026-09-07&to=2026-11-30&format=xlsx' \
  -o mira-pilot.xlsx
```

`participants` requires `MIRA_ANALYTICS_PEOPLE_TOKEN`, which also reads aggregates. It shows
the GitLab MR IID, author and updater IDs, updater username, and review/update times. No note
bodies or diffs are exported. Requests exceeding 50,000 rows per table return 413 rather than
silently truncating. Split them by period or project. Neither key can submit assessments.

## What the numbers mean

- One trend row per **project × period**, including quiet periods. `no_data` means before
  collection started; counts are blank. `partial` flags a clipped/current period or collection
  starting mid-period. Zero means no observed event; blank percentages have no denominator.
  `*_delta_pp` compares adjacent complete rows for the same project in percentage points.
- Adoption: configured projects are the **current pilot scope**, not all company repositories.
  Active projects had at least one real published review. `reviewed_mrs` counts distinct MRs.
  `eligible_mrs` counts MRs with an observed policy-triggering webhook in the period;
  `covered_mrs` counts those reviewed after that trigger before close and before period end.
  These are not a census of GitLab MRs if hooks were missing.
- Engagement: `calls` counts human-created notes explicitly addressed to Mira, once per note.
  System notes, edits, known bot accounts and entries without a usable user ID are excluded.
  `top_caller_pct` is the busiest person's calls divided by all calls in that project/period.
- Return: `exposed_authors` counts identifiable authors who had an automatic live review by
  period end (including earlier periods). `returning_authors` counts those who explicitly
  called Mira in **another MR of the same project** during the period and after exposure.
  A same-MR reply, a call before exposure, or a manual review is not sufficient.
- Follow-up: group MRs by the first observed live finding, then look for new heads within
  168 hours and before closure. Count an author once if they pushed to their own MR. A SHA
  change is not proof of a fix. Recent cohorts may grow; `pending_followups` counts MRs
  whose window is still open. Unknown actors are not attributed to the author.
- Incremental value: `findings` counts first-observed, unmuted published fingerprints per MR;
  subsequent reviews do not inflate it. `mira_first_pct` = confirmed Mira-first findings /
  (confirmed Mira-first + confirmed human-first). Always read it with `assessed` and `findings`.
  Unassessed and not-confirmed findings are not failures. Later assessments update the
  original publication cohort, not the month of data entry.

## Review time and queue

These columns are available in both `trends` and `summary`:

| Metric | Definition |
|---|---|
| `avg_review_seconds`, `timed_reviews` | Mean seconds from first worker command dispatch to live GitLab publication, grouped by publication time. Includes worker-queue time, retries and publication; excludes intake, CI waits and dry runs. No matched publications → blank mean. The summary weights by reviews, not projects. |
| `became_stuck_reviews` | Distinct review commands still unfinished 15 minutes after first dispatch, counted once in the period they crossed that threshold. A retry does not restart this clock. “Overdue” is a latency signal, not proof of deadlock. |
| `stuck_reviews` | How many of those commands were unfinished immediately before period end (or as of export for the live period). Includes overdue retry waits; excludes closed failures and expirations at that cutoff. Operational command counts include dry runs, never chat or description commands. |
| `avg_queue_depth` | Time-weighted number of review jobs waiting in the **intake** queue: sum of each waiting interval clipped to the observed period / observed wall seconds. Includes jobs still waiting. Two jobs waiting half the period give 1. This is not the worker command queue, CI waiting or running work. |
| `avg_queue_wait_seconds` | Mean seconds from intake submission to first pickup for jobs taken during the period. May include waiting from a preceding period. Blank if no pickups. |
| `queue_observed_seconds` | Length of observed wall time; if a project joined mid-period only the observed portion counts. The summary adds job-seconds across observed projects and divides by wall time since the first project's coverage started. |

Duration and overdue metrics use retained publication and command history. Queue history begins
when the upgraded core roles start tracking the pilot: blank before collection, zero for an
observed empty queue. Restart both core roles on rollout. Pre-upgrade messages have no intake
stamp. Capture uses the first pickup, not processing or acknowledgement time; synchronize core
clocks. If the producer misses the database write the consumer reconstructs it from the message.
If recording the pickup fails, the tracked delivery is returned to RabbitMQ for retry.

## Assess a monthly sample

Export `dataset=findings` for the month. Select MRs without first inspecting their outcome.
Read the GitLab discussion chronology and the eventual change; assess each sampled fingerprint
as `mira_first`, `human_first` or `not_confirmed`. Leave uncertain/unexamined findings blank.
Record each decision from an operator machine with database access:

```sh
psql "$DATABASE_URL" -v project='group/project' -v mr=17 \
  -v fingerprint='<fingerprint from export>' -v assessment=mira_first \
  -f scripts/tools/assess-pilot-finding.sql
```

An unknown finding or unsupported assessment fails. Reapplying a label is idempotent.
History starts at enablement; old review rows cannot distinguish dry-run, bot exposure or human
reactions. Missing hooks, interruptions in collection or renamed project paths need operational
context; the report does not infer a backfill or a project rename.
