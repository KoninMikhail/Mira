---
phase: 06-core-bridge
plan: "05"
subsystem: core-bridge
tags: [rabbit, orchestrator, deploy, dev-stack, deepseek]

requires:
  - phase: 06-04
    provides: result handler, command sweeper, and result consumer
provides:
  - Core-side Rabbit command publisher and result source
  - Worker bridge opened only when execution mode is not inline
  - orchestrator role, with worker kept as a deprecated alias
  - Dev compose service worker with no core secrets
  - One verified DeepSeek review on the dev stack
affects: [07-cutover]

tech-stack:
  added: []
  patterns:
    - "The worker bridge is opened only when MIRA_EXECUTION is not inline and the role is not poller."
    - "Pending review job keys are stored as base64url so Postgres text does not see a NUL."

key-files:
  created:
    - src/adapters/queue/rabbit/worker-command-publisher.ts
    - src/adapters/queue/rabbit/worker-result-consumer.ts
    - src/entrypoints/worker-bridge.ts
  modified:
    - src/entrypoints/main.ts
    - deploy/entrypoint.sh
    - deploy/docker-compose.dev.yml
    - deploy/docker-compose.yml
    - deploy/docker-compose.prod.yml

key-decisions:
  - "The recorded working review path is DeepSeek on the dev stack, with MIRA_PUBLISHER=gitlab. An earlier Cursor grok-4.7 note on the same MR is not the recorded provider."
  - "Reply, description rewrite, lost-result retry, shadow, and inline-with-MIRA_EXECUTION-unset were not run. They are not passed."

patterns-established:
  - "Pattern: MIRA_PROCESS=worker starts dist/entrypoints/worker/main.js. ROLE selects api, poller, or orchestrator."

requirements-completed: [BRG-01, BRG-02, BRG-03, OPS-01]

duration: 3h
completed: 2026-12-16
---

# Phase 6 Plan 05: Wire and Verify the Worker Bridge Summary

**Core publishes worker commands over RabbitMQ, the orchestrator consumes results, and one DeepSeek review on the dev stack posted a Mira summary.**

## Performance

- **Duration:** about 3 h from the first task commit to this close-out (phase 8 commits landed in between)
- **Started:** 2026-12-16T10:39:15Z
- **Completed:** 2026-12-16T13:49:00Z
- **Tasks:** 5 (Task 0 was a precondition gate; Tasks 1–4 were already on main; Task 5 is this record)
- **Files modified:** 14 in the code commits, plus this summary and the phase spec

## Accomplishments

- Core can publish a worker command and consume `mira.core.results`.
- `ROLE=orchestrator` runs the legacy loop plus the result consumer and sweeper when execution mode is not `inline`.
- The dev worker process had no `DATABASE_URL`, `POSTGRES_URL`, `GITLAB_TOKEN`, or `LLM_API_KEY`.
- One live review completed through the worker and was published to GitLab.

## Task Commits

Each task was committed atomically. These commits were already on `main` before this close-out:

1. **Task 1: Core-side Rabbit adapters** - `2bba857` (feat)
2. **Task 1 follow-up: abort timing bound** - `fdcb387` (test)
3. **Task 2: Bridge factory** - `fb1bdcb` (feat)
4. **Task 3: Composition root and roles** - `14dac86` (feat)
5. **Task 4: Deploy and docs** - `2012f5a` (build)
6. **Task 4 follow-up: Node 26 images** - `515095a` (build)
7. **Task 5 bugfix: pending job keys** - `ba91d4e` (fix)

Task 0 was a precondition gate and has no commit.

**Plan metadata:** `docs(worker): record the DeepSeek dev-stack review`

## Files Created/Modified

- `src/adapters/queue/rabbit/worker-command-publisher.ts` - confirm-publish of worker commands
- `src/adapters/queue/rabbit/worker-result-consumer.ts` - core-side result source
- `src/entrypoints/worker-bridge.ts` - opens topology, ledger, dispatcher, and the bus
- `src/entrypoints/main.ts` - `orchestrator` role and the bridge when mode is not `inline`
- `deploy/entrypoint.sh` - `MIRA_PROCESS=worker` starts the worker entrypoint
- `deploy/docker-compose.dev.yml` - `orchestrator` plus a secret-free `worker`
- `deploy/docker-compose.yml`, `deploy/docker-compose.prod.yml` - role rename and a commented worker template
- `docs/04-architecture/worker-layer.md` - Phase 6 bridge note

`.env.example` and `docs/03-reference/environment.md` were updated in `2012f5a`. Later uncommitted edits in those files are unrelated and were not part of this close-out.

## Dev-stack evidence (verified 2026-12-16)

MR: https://gitlab.ai-referent.ru/products/ai-referent/file-parsers/pdf-statement-parser/-/merge_requests/275

- Project: `products/ai-referent/file-parsers/pdf-statement-parser`
- IID: 275
- Head: `170ef8494650495b5915af9c2d17f31fb54783a1`
- Stack: `deploy/docker-compose.dev.yml`, image `mira-review-bot:dev`, Node v26.15.0
- Poller was not started
- Core: `MIRA_EXECUTION=worker`, `MIRA_PUBLISHER=gitlab`, `MIRA_WORKER_DEFAULT_MODEL=deepseek-flash`
- Worker: `WORKER_PROVIDER=openai`, `WORKER_OPENAI_PROFILE=deepseek`, `WORKER_LLM_BASE_URL=https://api.deepseek.com`
- Worker process env did not contain `DATABASE_URL`, `POSTGRES_URL`, `GITLAB_TOKEN`, or `LLM_API_KEY`

Synthetic GitLab Note Hook `POST /webhook` with `X-Gitlab-Event: Note Hook` and body `@mira review` returned 202.

Logs:

- api `chatops.review` at 2026-12-16T13:28:01.326Z
- orchestrator `review.rereview` trigger `chatops` at 13:28:01.536Z
- `dispatch.sent` kind `review` route `default` model `deepseek-flash` attempt 1 at 13:28:03.484Z
- `review.dispatched` at 13:28:03.484Z
- worker `command.received` at 13:28:03.534Z
- worker `command.finished` status `succeeded` at 13:30:59.903Z
- orchestrator `gitlab.publish` at 13:31:09.182Z: `summary_updated` true, `discussions_created` 14, `discussions_resolved` 0, `findings_active` 14, approval `unapproved`
- one `gitlab.publish.inline_fallback` HTTP 400 for discussions on file `app/config/currency_mentions/catalog.json`

A Mira summary note is on the MR. Verdict text: «так мержить нельзя», 1 critical, 1 important, 12 notes.

An earlier Cursor grok-4.7 attempt on the same MR succeeded on attempt 2 and posted a note the user later deleted. That run is not the recorded provider. The recorded working path is DeepSeek.

## Decisions Made

- Close 06-05 on the review path the user accepted. Do not treat the five unrun checks as passed.
- The recorded publisher for this check was `gitlab`, not the plan's dry-run `log`.
- Do not change the CREATE TYPE startup race or the RabbitMQ-versus-`node --watch` restart gap in this close-out.

## Deviations from Plan

### Not verified (Task 5)

The plan asked for a dry-run (`MIRA_PUBLISHER=log`) of review, reply, describe, a lost-result retry, shadow, and inline. The user accepted the live DeepSeek review above and told the orchestrator to continue. These five checks were **not** run. No logs are invented for them.

1. Reply in a Mira thread — **not verified**
2. `@mira rewrite the description` — **not verified**
3. Lost-result retry (stop worker, grace, attempt 2) — **not verified**
4. Shadow mode (`shadow.compare`) — **not verified**
5. Inline mode with `MIRA_EXECUTION` unset (no `worker_bridge.open`) — **not verified**

`SELECT status FROM worker_command` was not recorded for this run. The worker log `command.finished` status `succeeded` and the orchestrator `gitlab.publish` line are the recorded completion evidence.

### Auto-fixed Issues

**1. [Rule 1 - Bug] Pending job key contained a NUL**
- **Found during:** Task 5 (dev-stack review)
- **Issue:** `PgPendingDedup` inserted a job key with NUL separators. Postgres rejected it (`SQLSTATE 22021`) and the webhook enqueue crashed before a worker command was published.
- **Fix:** store the key as base64url (`ba91d4e`).
- **Files modified:** queue pending-dedup store and its test
- **Verification:** the DeepSeek review above was enqueued and completed after the fix
- **Committed in:** `ba91d4e`

**2. [Rule 3 - Blocking] Images were still Node 24**
- **Found during:** Task 4 / stack boot
- **Issue:** `engines` requires Node 26. The images were `node:24-bookworm-slim`.
- **Fix:** base the dev and prod images on Node 26 (`515095a`). The verified stack reported Node v26.15.0.
- **Committed in:** `515095a`

**3. [Rule 1 - Bug] Result-source abort test was too tight**
- **Found during:** Task 1
- **Issue:** a 50 ms ceiling failed when the full suite loaded the event loop.
- **Fix:** require `take` to resolve `undefined` within one second (`fdcb387`).
- **Committed in:** `fdcb387`

---

**Total deviations:** 3 auto-fixed (2 bugs, 1 blocking) and 5 verification checks left unrun by acceptance.
**Impact on plan:** The review path works on the dev stack. Reply, describe, retry, shadow, and inline were not demonstrated.

## Issues Encountered

- First boot of `api` and `orchestrator` can race `CREATE TYPE` (`pg_type_typname_nsp_index`). A second start succeeds. Not changed here.
- RabbitMQ can accept connections after its healthcheck. `node --watch` does not retry a fatal startup error, so a restart is required. Not changed here.
- One inline discussion fallback returned HTTP 400 for `app/config/currency_mentions/catalog.json`. The summary note was still posted (14 discussions created). Not changed here.
- The poller was not started for this check.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Ready for 07-01 (abandon open commands on an inline orchestrator start, and the cutover runbook).
- Do not start 07-02. That plan is the human cutover.
- Do not treat phase 6 acceptance as fully met: shadow, reply, describe, lost-result retry, and inline-unset were not run.

## Self-Check: PASSED

- `06-05-SUMMARY.md` is this file. `06-SPEC.md` ticks `[06-05]`.
- Commits `2bba857`, `fdcb387`, `fb1bdcb`, `14dac86`, `2012f5a`, `515095a`, and `ba91d4e` are on `main`.

---
*Phase: 06-core-bridge*
*Completed: 2026-12-16*
