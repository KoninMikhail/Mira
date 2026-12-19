---
phase: 06-remove-poller
reviewed: 2026-12-18T13:10:00Z
depth: standard
files_reviewed: 31
files_reviewed_list:
  - deploy/Dockerfile
  - deploy/config.example.yml
  - deploy/docker-compose.dev.yml
  - deploy/docker-compose.prod.yml
  - deploy/entrypoint.sh
  - docs/04-architecture/presence-and-ci-wait.md
  - docs/04-architecture/review-pipeline.md
  - docs/04-architecture/triggers.md
  - scripts/README.md
  - scripts/app/build.sh
  - scripts/app/gen-secrets.sh
  - scripts/tools/scale-workers.sh
  - scripts/tools/shell.sh
  - src/adapters/operator/mcp/server.ts
  - src/adapters/operator/policy-harness.test.ts
  - src/adapters/operator/policy-harness.ts
  - src/adapters/queue/rabbit/dedup.ts
  - src/adapters/vcs/gitlab/reader.ts
  - src/config/policy-config.ts
  - src/config/route-catalog.test.ts
  - src/core/ci/classify.ts
  - src/core/orchestrator/pipeline.ts
  - src/core/policy/index.ts
  - src/core/policy/policy.test.ts
  - src/core/policy/types.ts
  - src/core/ports/fakes.ts
  - src/core/ports/index.ts
  - src/entrypoints/main.ts
  - src/entrypoints/role.test.ts
  - src/entrypoints/role.ts
  - src/entrypoints/worker-bridge.ts
findings:
  critical: 1
  warning: 1
  info: 2
  total: 4
status: issues_found
---

# Phase 06: Code Review Report

**Reviewed:** 2026-12-18T13:10:00Z
**Depth:** standard
**Files Reviewed:** 31
**Status:** issues_found

## Summary

Reviewed the poller-removal diff from `41ebbbf` through HEAD (`src`, `deploy`, `scripts`) plus the architecture docs this phase rewrote. Deleted `src/entrypoints/poller/` is an intentional removal. `ROLE=poller` fails in `parseRole` with the dedicated error. A root `discovery` key fails in `parsePolicyConfig`. Compose no longer defines a poller service. Auto-webhook wiring in the api role is intact (`readAutoWebhookSettings`, `runHookReconciler`, `isMember`).

The phase doc that replaced the poller now claims the orchestrator re-enqueues a SHA after red or timeout CI. The composition root does not. A pipeline status change does not emit a merge-request webhook, so red→green on the same SHA never starts another review.

## Narrative Findings (AI reviewer)

## Critical Issues

### CR-01: Red or timeout CI never schedules a follow-up review

**File:** `src/entrypoints/main.ts:286-304`
**Issue:** `createReviewPipeline` still calls `onCiMayChange` when the settled CI kind is `red` or `timeout` (`src/core/orchestrator/pipeline.ts:141` and `:180`, via `ciOutcomeMayChange`). `main.ts` no longer passes that callback. `onWaiting` only runs for `presence.kind === 'wait'` and for a not-ready dispatch (`pipeline.ts:122-124` and `:163-169`); it is not the red/timeout path. Auto-webhook hooks subscribe only to merge-request and note events (`src/adapters/vcs/gitlab/hooks.ts:28-30`). GitLab does not send a merge-request hook when the pipeline on an unchanged SHA goes from red to green. The poller was the producer that listed the open MR again after `onCiMayChange` cleared `handled`. That producer is gone, and nothing replaced it.

`docs/04-architecture/presence-and-ci-wait.md:61-64`, edited in this phase, still states that red→green on the same SHA is a new review and that "On red/timeout the orchestrator re-enqueues after `CI_RETRY_MS`". The idempotency key would accept `+ci.green` after `+ci.red`, but no job is enqueued, so the second review never starts. describes the same red→green rule.

A synchronous `queue.enqueue` inside the callback would also fail: the dedup claim is held until `ack` after the handler returns (`src/core/orchestrator/worker.ts:43-60`, `src/adapters/queue/rabbit/rabbit-queue.ts:80` and `:148`). The follow-up must be delayed, which is what `onWaiting` already does for the wait path.

**Fix:**

```typescript
const scheduleRetry = (job: ReviewJob): void => {
  const timer = setTimeout(() => {
    ciRetryTimers.delete(timer);
    void queue.enqueue(job);
  }, CI_RETRY_MS);
  ciRetryTimers.add(timer);
};

const handle = createReviewPipeline({
  // ...existing deps...
  onWaiting: scheduleRetry,
  onCiMayChange: scheduleRetry,
  // ...
});
```

Keep the delay. An immediate enqueue while the handler is still inside `runWorker` loses the dedup claim and the follow-up is dropped.

## Warnings

### WR-01: Postgres guard opens SQLite before it fails startup

**File:** `src/entrypoints/main.ts:180-186`
**Issue:** Every core role must fail when `MIRA_STORE` is not `postgres`. The check runs only after `createStore`. The default mode is `sqlite` (`storeMode` at `:557-558`). `createStore` (`:613-618`) then constructs `SqliteStateStore`, which opens the database file and migrates it in the constructor (`src/adapters/store/sqlite/sqlite-store.ts:27-29`). The core image sets `MIRA_DB_PATH=/data/mira.db` (`deploy/Dockerfile:28`) and does not set `MIRA_STORE`. A container started without the compose env therefore creates `/data/mira.db`, logs `store.sqlite`, and only then throws `ROLE=… requires MIRA_STORE=postgres`. If SQLite itself throws (bad path, read-only filesystem), the operator never sees the postgres error. The throw is outside the `try/finally` that closes the store (`main.ts:356-362`), so the handle is not closed on this path.

**Fix:**

```typescript
if (storeMode() !== 'postgres')
  throw new Error(`ROLE=${role} requires MIRA_STORE=postgres (worker command ledger)`);

const store = await createStore(logger);
```

Move the guard above `createStore`. Leave the SQLite adapter in the tree; do not call it from `main` on the failure path.

## Info

### IN-01: Trigger diagram no longer shows how a job enters the queue

**File:** `docs/04-architecture/triggers.md:169-182`
**Issue:** This phase removed `POLL_LOOP -->|enqueue| Q` and did not add the webhook or ChatOps edge. The diagram shows `RabbitQueue` with no producer, while the prose above it says webhooks and ChatOps enqueue `ReviewJob`s.
**Fix:** Draw `Webhook` and `ChatOps` into `RabbitQueue`. Drop the `Cursor CLI` edge from `createReviewPipeline`; the model runs in the worker.

### IN-02: Pipeline doc still names poll as a live trigger

**File:** `docs/04-architecture/review-pipeline.md:156`
**Issue:** The idempotency section still says "A repeat webhook/poll for the same SHA". Poll is no longer a producer.
**Fix:** Say "A repeat webhook for the same SHA".

---

_Reviewed: 2026-12-18T13:10:00Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
