# Phase 7 spec: worker cutover

**Requirements:** CUT-01 · **Depends on:** Phase 6 (all plans 06-01..06-05 done, dev-stack checkpoint confirmed) · **Changes live behavior:** 07-01 already shipped. 07-02 changes no source. It soaks the worker path and drills the image-tag rollback.

## Goal

Every enabled project runs `review`, `describe`, and `reply` through the worker with publication. There is no project allowlist and no shadow period. Plan 07-02 is a worker-only soak (S0–S4) plus the image-tag rollback drill in `docs/05-operations/worker-cutover.md` section 8 (S5). Core startup calls `readExecutionSettings()` from `src/entrypoints/main.ts`. That function throws for `MIRA_EXECUTION=inline` and `MIRA_EXECUTION=shadow`, so `api`, `poller`, and `orchestrator` cannot boot with those values. A human sign-off after the soak, once they write it, is the start gate for the `core` workstream (core Phase 0). This spec does not record that sign-off.

## Decisions taken in this spec

### 2026-12-18 — inline and shadow are retired

- Core always dispatches to the worker. `rejectRetiredExecution` throws unless `MIRA_EXECUTION` is unset or `worker`. `rejectProjectList` throws when `MIRA_EXECUTION_PROJECTS` lists any project. Shadow compare is not a live mode.
- Plan 07-02 is a worker-only soak plus the image-tag drill (runbook §8). It does not set `MIRA_EXECUTION=shadow`, does not collect G1–G6, and does not roll core back to `inline`.
- Plan 07-01 implemented `abandonOpen` for an inline orchestrator start. That record stays in "Behavior (plan 07-01 code change)". Plan 07-02 must not execute it, because inline cannot boot.
- Rollback for the remaining gate is redeploying the previous worker image tag. Commands not yet acked are redelivered. Nothing is abandoned by that drill.
- **Live soak gates** (worker publication, every enabled project together):

  | ID | Gate | Default |
  | --- | --- | --- |
  | S0 | Window | ≥ 10 calendar days and ≥ 50 worker reviews and ≥ 10 assistant commands |
  | S1 | Stuck rows (open past `deadline_at` + 1 h) | 0 |
  | S2 | Duplicate publications (SQL D1 returns rows; human spot-check of 10 MRs finds two summaries for one head) | 0 |
  | S3 | Terminal failures (`failed` + `expired`, non-shadow) / all non-shadow commands | ≤ 5 % |
  | S4 | `${prefix}.core.results` and `${prefix}.worker.dead` depth at the end of the window | 0 |
  | S5 | Image-tag drill (runbook §8): previous worker tag, unacked commands redeliver, no inline abandon | yes |

- **Metrics stay out of scope.** 06-SPEC deferred labeled metrics to Phase 7. They are not needed for the soak evidence (the SQL in runbook §9 is exact), and the metric registry is in-memory only: `createMetricRegistry()` supports labels, but nothing reads `snapshot()` and there is no `/metrics` endpoint (`src/observability/metrics.ts`, `src/entrypoints/main.ts`). They move to a follow-up. See "Out of scope".
- **OD-3 (one queue per route)** is a follow-up the human may record from reply latency during the soak. It is not a switch gate. Recommendation carried forward: keep one queue unless the reply p95 latency exceeds 5 minutes.

### Recorded by plan 07-01 (historical). Plan 07-02 does not execute this.

- **Rollback strands commands today — fixed by a small code task (plan 07-01).** In the Phase 6 composition root, the worker bridge
  (result consumer + sweeper) was opened only when `MIRA_EXECUTION` ≠ `inline` (06-05 Task 3, steps 3 and 6). After a flip to
  `inline`, worker results would stay in `${prefix}.core.results` and `worker_command` rows would stay `dispatched` / `retry-wait`. When worker
  mode was enabled again later, the consumer would publish stale replies and the sweeper would re-dispatch old commands. Meanwhile
  an in-flight review is done by nobody: its review key was never recorded, and the poller's process-local `handled` set stops
  it from being re-enqueued.
  **Fix that plan shipped:** when the `orchestrator` starts with mode `inline` and `MIRA_STORE=postgres`, it **abandons** every open command
  (`dispatched` or `retry-wait` → `failed` with a fixed failure) and re-enqueues each abandoned non-shadow `review` as a legacy
  `ReviewJob`, so the inline pipeline reviews it. Late worker results for abandoned rows hit the existing "terminal → `duplicate`"
  guard and are never published. Abandoned `describe` / `reply` commands are logged (`worker.abandoned`) for manual follow-up;
  they are not replayed inline (the note body is not stored in a form `handleMrNote` accepts).
  Why abandon and not drain: a rollback happens because the worker is broken or publishes bad output. Draining would publish more
  of that output, or, if the worker is down, end in unavailable notes after three attempts (about 47 minutes).
  **07-02 must not run this fix.** `MIRA_EXECUTION=inline` throws in `rejectRetiredExecution` before the process can abandon rows.
- **Rollback order (historical, inline flip):** flip `api` first, then `orchestrator`. Not a 07-02 step.
- **Allowlist footgun (superseded 2026-12-18).** The Phase 6 note was: `MIRA_EXECUTION_PROJECTS` empty means all projects. A listed project now throws at startup. There is no allowlist to edit. Do not set the variable.
- **Shadow parity (superseded 2026-12-18).** G1–G6 and the shadow pair columns were the original proposal. Plan 07-02 does not collect them. The numbers stay here so the runbook's older tables have a source. `findingFingerprint` hashes `category|filePath|message` (`src/core/idempotency/fingerprint.ts`), and two model runs almost never produce the same message text. That is why overlap was informational.

  | ID | Gate (per pilot project, shadow period) | Default |
  | --- | --- | --- |
  | G1 | Compared shadow review pairs, over at least 5 calendar days | ≥ 30 |
  | G2 | Worker failure rate on shadow reviews (`failed` + `expired`) / all shadow reviews | ≤ 5 % |
  | G3 | Verdict match rate over compared pairs | ≥ 0.75 |
  | G4 | Finding volume ratio: Σ worker fingerprints / Σ inline fingerprints over compared pairs | 0.67 … 1.5 |
  | G5 | `worker.prompt_revision_mismatch`, `result.malformed`, messages in `${prefix}.worker.dead`, stuck rows | all 0 |
  | G6 | Shadow `describe` + `reply`: succeeded / all | ≥ 95 % |

## Behavior (plan 07-01 code change)

This section records what plan 07-01 implemented. Plan 07-02 must not execute it, because an orchestrator with `MIRA_EXECUTION=inline` cannot boot.

### `CommandLedger.abandonOpen`

```ts
/** Atomic per row: 'dispatched' or 'retry-wait' → 'failed' with `failure` (dueAt cleared), oldest createdAt first, max `limit`. Returns the updated rows. */
abandonOpen(now: Date, failure: WorkerFailure, limit: number): Promise<CommandRecord[]>;
```

Memory: filter open rows, sort by `createdAt` asc then `commandId` asc, take `limit`, set `status 'failed'`, `lastFailure = failure`,
delete `dueAt`, `updatedAt = now`. Postgres:

```sql
UPDATE worker_command
SET status = 'failed', last_failure = $2::jsonb, due_at = NULL, updated_at = $1::timestamptz
WHERE command_id IN (
  SELECT command_id FROM worker_command
  WHERE status IN ('dispatched', 'retry-wait')
  ORDER BY created_at, command_id
  LIMIT $3
  FOR UPDATE SKIP LOCKED
)
AND status IN ('dispatched', 'retry-wait')
RETURNING *
```

### `abandonOpenCommands` — `src/core/orchestrator/abandon-commands.ts`

```ts
export const ABANDON_FAILURE: WorkerFailure; // { class: 'permanent', code: 'internal', message: 'abandoned: core runs with MIRA_EXECUTION=inline' }
export interface AbandonDeps { ledger: CommandLedger; enqueue(job: ReviewJob): Promise<unknown>; clock: Clock; logger: CoreLogger; batch: number; }
export interface AbandonCounts { reviews: number; notes: number; shadow: number; }
export async function abandonOpenCommands(deps: AbandonDeps): Promise<AbandonCounts>;
```

Loop: `rows = await ledger.abandonOpen(clock.now(), ABANDON_FAILURE, batch)` until it returns `[]`. Per row:

- `meta.shadow === true` → `shadow += 1`; log `info worker.abandoned` (`command_id`, `kind`, `project_id`, `mr_iid`, `shadow: true`). No enqueue (inline already ran).
- `kind === 'review'` → `enqueue({ projectId, mrIid, headSha: record.headSha, trigger: meta.trigger ?? 'poll', enqueuedAt: clock.now().toISOString() })`;
  `reviews += 1`; log `warn worker.abandoned` (`command_id`, `kind`, `project_id`, `mr_iid`, `head_sha`, `requeued: true`).
  An `enqueue` rejection is logged as `error worker.abandon_requeue_failed` and does not stop the loop.
- `describe` / `reply` → `notes += 1`; log `warn worker.abandoned` (`command_id`, `kind`, `project_id`, `mr_iid`, `note_id`, `discussion_id`).

### Composition root

What 07-01 wired: `orchestrator` role, mode `inline`, `MIRA_STORE=postgres` (the bridge is not opened): before `runWorker` starts, run
`abandonOpenCommands({ ledger: new PostgresCommandLedger({ pool }), enqueue: (job) => queue.enqueue(job), clock, logger, batch: 100 })`
and log `info worker.abandon.done` with the counts. Any error → log `error worker.abandon.failed` and continue the startup
(the inline rollback must never be blocked by the abandon step). Roles `api` and `poller` never abandon.

The Phase 6 sentence 07-01 replaced was "With `MIRA_EXECUTION` unset … no `worker_command` query runs". 07-01's replacement was: "… the only `worker_command` query is one
abandon `UPDATE` at orchestrator startup when `MIRA_STORE=postgres`." That startup path is not reachable: `readExecutionSettings()` calls `rejectRetiredExecution` and throws on `inline`.

## Operational behavior (plan 07-02)

1. The human agrees the project set is every project the bot already has enabled. Do not write those ids into `MIRA_EXECUTION_PROJECTS`.
2. The human confirms `MIRA_PUBLISHER=gitlab`.
3. The human confirms the S0 window (≥ 10 calendar days, ≥ 50 worker reviews, ≥ 10 assistant commands), or writes a different window.
4. The human names a test MR.
5. The human confirms prod `api` and `orchestrator` have `MIRA_EXECUTION` unset or `worker`, and `MIRA_EXECUTION_PROJECTS` unset.
6. One review and one reply succeed on the test MR with publication. `describe` runs only if the human agrees.
7. Image-tag rollback drill only (runbook §8). Do not flip core to `inline`. Do not run `abandonOpenCommands`.
8. Daily soak logs for S1–S4. S0 is the window from step 3. S5 is the drill from step 7.
9. Written sign-off is copied into `07-02-SUMMARY.md` only after the human writes it. This spec does not record a soak pass.

Runbook §3, §5, §6, and §7 still describe shadow, an allowlist, and a full rollback to `inline`. Do not execute those sections. §8 is the rollback drill. §9 S1, D1, and S3 are the soak queries.

## Out of scope

- Labeled metrics for the bridge and the worker (follow-up; see Decisions).
- Replaying abandoned `describe`/`reply` inline.
- Enabling routes on adapters other than `openai` (Phases 8–10).
- Booting `inline` or `shadow`. Further legacy cleanup stays in the core workstream. Plan 07-02 does not remove code.

## Acceptance

- Plan 07-01: ledger contract rows 17–19 green on memory (and on Postgres in the integration run); `abandonOpenCommands` unit tests green;
  `npm run typecheck`, `npm run lint`, `npm test` green; the runbook exists and is linked from `docs/05-operations/README.md`.
- Plan 07-02 is closed as-is. `07-02-SUMMARY.md` records the 06-05 review and the human waiver. It does not contain a soak log, a reply, a describe, or an image-tag drill.

## Plans

- [x] [07-01](./07-01-PLAN.md) — abandon open commands on an inline start; cutover runbook (historical; 07-02 must not execute the abandon)
- [x] [07-02](./07-02-PLAN.md) — closed as-is on 2026-12-18; soak, reply, describe, and the image-tag drill were not run
