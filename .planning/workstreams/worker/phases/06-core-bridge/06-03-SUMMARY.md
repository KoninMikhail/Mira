---
phase: 06-core-bridge
plan: "03"
subsystem: core-bridge
tags: [dispatcher, shadow, review-execution, assistant-dispatch]

requires:
  - phase: 06-02
    provides: InMemoryCommandLedger, FakeCommandBus, and command ids from buildCommand
provides:
  - createDispatcher publishes one command or returns duplicate, no-diff-refs, stale-head, or bus-unavailable
  - Shadow fingerprint comparison and review/assistant execution hooks
  - Pipeline and handleMrNote stay on the inline path when the new deps are unset
affects: [06-04, 06-05]

tech-stack:
  added: []
  patterns:
    - "Worker mode returns before checkout. Shadow always continues inline."
    - "A bus that does not confirm leaves the ledger row dispatched for the sweeper."
    - "Optional execution and assistantDispatch mean the legacy path. Existing tests do not pass them."

key-files:
  created:
    - src/core/dispatch/dispatcher.ts
    - src/core/dispatch/shadow.ts
    - src/core/dispatch/review-execution.ts
    - src/core/dispatch/assistant-dispatch.ts
    - src/core/dispatch/test-support.ts
  modified:
    - src/core/dispatch/index.ts
    - src/core/orchestrator/pipeline.ts
    - src/core/assistant/handle-note.ts
    - src/core/assistant/index.ts

key-decisions:
  - "Worker mode returns before checkout. Shadow always runs inline. A shadow dispatch failure is logged and does not fail the review."
  - "An assistant bus failure stays dispatched so the note is not answered twice."
  - "Notes do not send expectedHeadSha. A stale-head outcome on that path falls back to inline."

patterns-established:
  - "dispatch.sent, review.dispatched, and shadow.compare use snake_case log fields."

requirements-completed: [BRG-01, BRG-03]

duration: 21min
completed: 2026-12-16
---

# Phase 6 Plan 3: Command Dispatch Summary

**The dispatcher sends review, describe, and reply commands; shadow mode still runs the inline review and never fails it**

## Performance

- **Duration:** 21 min
- **Started:** 2026-12-16T09:47:00Z
- **Completed:** 2026-12-16T10:08:00Z
- **Tasks:** 6 (Task 0 gate plus 5 commits)
- **Files modified:** 15

## Accomplishments

- `createDispatcher` claims the command in the ledger, then publishes. Duplicate, missing diff refs, and a stale review head do not publish.
- Shadow comparison is fingerprint overlap plus verdict equality. Review shadow records the inline side after `store.record` and logs `shadow.compare` only when both sides exist.
- Worker mode returns before checkout in the pipeline and before the assistant engine in `runAssistant`. Unset deps keep the previous path.

## Task Commits

Each task was committed atomically:

1. **Task 1: Dispatcher** - `b953669` (feat)
2. **Task 2: Shadow comparison helpers** - `4dff099` (feat)
3. **Task 3: Review execution** - `41a8983` (feat)
4. **Task 4: Pipeline hook** - `b6ca424` (feat)
5. **Task 5: Assistant dispatch and note hook** - `0bf4f6c` (feat)

Task 0 was a precondition gate and has no commit.

**Plan metadata:** `docs(planning): summarize 06-03 command dispatch`

## Files Created/Modified

- `src/core/dispatch/dispatcher.ts` - ledger claim, then bus publish
- `src/core/dispatch/dispatcher.test.ts` - nine dispatch outcomes, including the concurrent duplicate
- `src/core/dispatch/test-support.ts` - recording logger and seeded MR harness
- `src/core/dispatch/shadow.ts` - sorted unique fingerprints and set overlap
- `src/core/dispatch/shadow.test.ts` - review side, text side, and comparison counts
- `src/core/dispatch/review-execution.ts` - inline, worker, and shadow before checkout
- `src/core/dispatch/review-execution.test.ts` - twelve mode and shadow-record cases
- `src/core/dispatch/assistant-dispatch.ts` - describe and reply commands for a note
- `src/core/dispatch/assistant-dispatch.test.ts` - eleven mode, payload, and failure cases
- `src/core/dispatch/index.ts` - exports the new functions
- `src/core/orchestrator/pipeline.ts` - `loadCiEvidence` and optional `execution`
- `src/core/orchestrator/pipeline.test.ts` - five added tests; previous tests unchanged
- `src/core/assistant/handle-note.ts` - optional `assistantDispatch`; exported reply constant
- `src/core/assistant/handle-note.test.ts` - six added tests
- `src/core/assistant/index.ts` - exports `DESCRIPTION_UPDATED_REPLY`

## Decisions Made

- A non-confirmed bus leaves the row `dispatched` and returns `bus-unavailable`. The review hook treats that as handled so the sweeper can retry. The assistant hook logs `assistant.dispatch_failed` and returns `dispatched` so the inline reply is not also posted.
- Shadow wraps dispatch in try/catch. Any throw logs `shadow.dispatch_failed` and the inline path continues. `shadowCommandId` is set only when the outcome is `dispatched`.
- Notes do not pass `expectedHeadSha`. If that outcome appeared, assistant dispatch would return `inline`.

## Deviations from Plan

None - plan executed exactly as written.

`handle-note.test.ts` extends the existing `handleMrNote` import so the new assertion can read `DESCRIPTION_UPDATED_REPLY`. oxlint `import/no-duplicates` rejects a second import from the same module. Existing test bodies were not edited. `pipeline.test.ts` is additions only.

## TDD Gate Compliance

The plan is `type: tdd`, and PLAN-CONVENTIONS requires one commit per task with `npm test` green before the commit. Each task's `<done>` names a single `feat(core)` commit. There is no separate `test(...)` commit. The dispatcher tests failed on `not implemented` before the implementation. Later tasks were written to the behavior block and verified green in that same commit.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- 06-04 can consume results, retry, and expire rows that this plan leaves `dispatched`.
- Composition root and `MIRA_EXECUTION` wiring stay in 06-05. The default remains `inline`.

## Known Stubs

None.

## Self-Check: PASSED

- FOUND: `src/core/dispatch/dispatcher.ts`
- FOUND: `src/core/dispatch/shadow.ts`
- FOUND: `src/core/dispatch/review-execution.ts`
- FOUND: `src/core/dispatch/assistant-dispatch.ts`
- FOUND: `src/core/dispatch/test-support.ts`
- FOUND: `b953669`
- FOUND: `4dff099`
- FOUND: `41a8983`
- FOUND: `b6ca424`
- FOUND: `0bf4f6c`

---
*Phase: 06-core-bridge*
*Completed: 2026-12-16*
