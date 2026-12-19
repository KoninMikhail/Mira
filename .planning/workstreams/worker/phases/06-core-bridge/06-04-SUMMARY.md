---
phase: 06-core-bridge
plan: "04"
subsystem: core-bridge
tags: [result-handler, sweeper, result-consumer, retry, shadow]

requires:
  - phase: 06-03
    provides: command ledger transitions, shadow comparison, and the dispatch path that inserts rows
provides:
  - createResultHandler publishes, retries, expires, or records a shadow side
  - sweepOnce republishes due retries and expires lost commands
  - runResultConsumer decodes one result at a time and acks or releases it
affects: [06-05, 07-cutover]

tech-stack:
  added: []
  patterns:
    - "Publish before finish. A GitLab error leaves the row dispatched for redelivery."
    - "Retry waits are 15s then 60s. Attempt 3 and a lost third attempt are terminal."
    - "Shadow rows never publish. An undecodable result is acked and dropped."

key-files:
  created:
    - src/core/orchestrator/handle-result.ts
    - src/core/orchestrator/command-sweeper.ts
    - src/core/orchestrator/result-consumer.ts
  modified:
    - src/core/orchestrator/index.ts
    - src/core/dispatch/test-support.ts

key-decisions:
  - "Unavailable reviews are published before finish, so a GitLab error stays redeliverable."
  - "Shadow compare uses the same fields as the inline side: command_id, verdict_match, overlap, inline_only, worker_only."
  - "assistant.failed logs command_id, the worker kind, the failure code, and the message. Nothing is posted."

patterns-established:
  - "Pattern: result publication is idempotent on redelivery because finish happens after the GitLab write."
  - "Pattern: the result consumer does not close its source. The composition root owns the connection."

requirements-completed: [BRG-02, BRG-03]

duration: 21min
completed: 2026-12-16
---

# Phase 6 Plan 04: Receive Results Summary

**Result handler publishes or retries a worker result before the ledger finish, the sweeper reclaims delayed and lost commands, and the consumer drops bytes that cannot be decoded.**

## Performance

- **Duration:** 21 min
- **Started:** 2026-12-16T10:11:21Z
- **Completed:** 2026-12-16T10:32:38Z
- **Tasks:** 3 (plus Task 0, a precondition gate)
- **Files modified:** 8

## Accomplishments

- A result is published at most once per `(commandId, attempt)` transition, and the GitLab write happens before `finish`.
- Retries wait 15 s after attempt 1 and 60 s after attempt 2. Attempt 3, and a lost command at attempt 3, is terminal.
- Shadow records are stored and compared. They never publish to GitLab.
- An undecodable result is acked and logged as `result.malformed`. It is not released back to the queue.

## Task Commits

Each task was committed atomically:

1. **Task 1: Result handler** - `365e5ff` (feat)
2. **Task 2: Sweeper** - `8eaa891` (feat)
3. **Task 3: Result consumer** - `cde7da9` (feat)

Task 0 was a precondition gate and has no commit.

**Plan metadata:** `docs(planning): summarize 06-04 result handling`

## Files Created/Modified

- `src/core/orchestrator/handle-result.ts` - publish, retry, expire, and shadow recording
- `src/core/orchestrator/handle-result.test.ts` - 29 cases from the plan table
- `src/core/orchestrator/command-sweeper.ts` - due retries and overdue expiry
- `src/core/orchestrator/command-sweeper.test.ts` - 6 sweeper cases
- `src/core/orchestrator/result-consumer.ts` - sequential decode, ack, and release
- `src/core/orchestrator/result-consumer.test.ts` - 5 consumer cases
- `src/core/orchestrator/index.ts` - exports the three modules
- `src/core/dispatch/test-support.ts` - `CapturingPublisher` and `resultHarness`

## Decisions Made

- Unavailable reviews follow the same publish-before-finish order as a successful review. Spec step 5 names `finish` first; the redelivery paragraph and the publisher-error test require the write first, otherwise a GitLab failure would become a duplicate and never retry.
- `shadow.compare` reuses the fields already logged by `afterInline`.
- `assistant.failed` names the worker kind, the failure code, and the message. The legacy note path's `channel` field is not on the command meta, so it is not invented here.
- Metrics hooks stay out of this plan. Plan 06-05 and Phase 7 own them.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Ready for 06-05 (Rabbit core side, composition root, deploy). The handler, sweeper, and consumer are exported from `src/core/orchestrator/index.ts`.
- `MIRA_EXECUTION` still defaults to `inline`. These modules are not wired into `main.ts`.
- Do not start 06-05 from this commit's leftover dirty files (lint tooling, docs, `.cursor/rules/graphify.mdc`).

## Tests Added

- 29 result-handler tests
- 6 sweeper tests
- 5 result-consumer tests
- Suite grew from 860 to 900. `npm run typecheck`, `npm run lint`, and `npm test` were green before each commit.

## Task 0

All five checks matched. `DESCRIPTION_UPDATED_REPLY`, `createReviewExecution`, the three unavailable-review exports, `decodeResult`, and `FakeVcsWriter.seedDiscussion` / `mrDescriptions` were present. typecheck, lint, and the existing 860 tests exited 0 before any edit.

## Self-Check: PASSED

- Created files exist: `handle-result.ts`, `handle-result.test.ts`, `command-sweeper.ts`, `command-sweeper.test.ts`, `result-consumer.ts`, `result-consumer.test.ts`.
- Commits `365e5ff`, `8eaa891`, and `cde7da9` are on `main`.

---
*Phase: 06-core-bridge*
*Completed: 2026-12-16*
