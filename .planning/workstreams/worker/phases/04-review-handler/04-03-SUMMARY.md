---
phase: 04-review-handler
plan: "03"
subsystem: review-handler
tags: [worker, review, parity, handler]

requires:
  - phase: 04-review-handler
    provides: partition, aggregate, normalize, parseReviewText, renderReviewPrompt, and loadFsPromptCatalog from plans 04-01 and 04-02
provides:
  - createReviewHandler for kind review
  - Worker process registration of the review handler and the filesystem prompt catalog
  - Golden parity between the legacy pipeline and the worker handler
affects: [05-assistant-handlers, 06-core-bridge]

tech-stack:
  added: []
  patterns:
    - "The review handler retries invalid JSON once and does not retry LlmError."
    - "A failed unit is a degradation. Every unit failing rethrows the last error."
    - "Parity tests live in src/entrypoints/parity and compare ReviewResult values."

key-files:
  created:
    - src/worker/handlers/review/handle-review.ts
    - src/worker/handlers/review/handle-review.test.ts
    - src/worker/handlers/review/index.ts
    - src/worker/handlers/index.ts
    - src/entrypoints/parity/review-parity.test.ts
    - src/entrypoints/parity/fixtures/review-cases.ts
  modified:
    - src/entrypoints/worker/main.ts
    - src/entrypoints/worker/providers.ts

key-decisions:
  - "Invalid JSON is retried once. LlmError is not retried. An aborted signal rethrows before the next unit."
  - "The worker entrypoint loads the filesystem prompt catalog and registers only the review handler."
  - "Golden cases deepEqual the legacy ReviewResult. Request counts match. Legacy code was not changed."

patterns-established:
  - "createReviewHandler owns the per-unit loop. Copied pure modules stay free of I/O."
  - "src/entrypoints/worker wires the handler. It does not import src/core."

requirements-completed: [REV-01]

duration: 18min
completed: 2026-12-16
---

# Phase 4 Plan 03: Review Handler Summary

**Review command handler registered in the worker, with four golden cases deep-equal to the legacy pipeline**

## Performance

- **Duration:** 18 min
- **Started:** 2026-12-16T08:23:04Z
- **Completed:** 2026-12-16T08:40:48Z
- **Tasks:** 3 (Task 0 was a precondition gate and produced no commit)
- **Files modified:** 8

## Accomplishments

- `createReviewHandler` partitions the diff, calls the model once per unit, retries invalid JSON once, and skips a failed unit.
- The worker process loads `loadFsPromptCatalog` and registers the review handler. `worker.started` logs `kinds: ['review']`.
- Four golden cases `deepEqual` the `ReviewResult` from `createReviewPipeline` and from the handler, and the HTTP request counts match.
- Test count went from 717 to 736. This plan added 19 tests.

## Task Commits

Each task was committed atomically:

1. **Task 1: createReviewHandler** - `495b39a` (feat)
2. **Task 2: Register the review handler in the worker** - `e6f686d` (feat)
3. **Task 3: Golden parity test** - `ec5cbf4` (test)

**Plan metadata:** pending docs commit for this summary.

## Files Created/Modified

- `src/worker/handlers/review/handle-review.ts` - `createReviewHandler`, `EMPTY_REVIEW_SUMMARY`, `REVIEW_ATTEMPTS`
- `src/worker/handlers/review/handle-review.test.ts` - the fifteen handler cases from the plan
- `src/worker/handlers/review/index.ts` - handler plus the copied review modules
- `src/worker/handlers/index.ts` - exports `createReviewHandler`
- `src/entrypoints/worker/providers.ts` - `createPromptCatalog`; `emptyPrompts` removed
- `src/entrypoints/worker/main.ts` - catalog load, review handler registration, `kinds: ['review']`
- `src/entrypoints/parity/fixtures/review-cases.ts` - four golden cases
- `src/entrypoints/parity/review-parity.test.ts` - legacy pipeline versus worker handler

## Decisions Made

- A unit `LlmError` stops that unit's attempts. `signal.aborted` rethrows that error and does not continue to the next unit.
- `defaultProjectPolicy` is a const. The parity test spreads it and overrides strictness, ignored globs, and `maxChunkTokens`. The plan wrote `defaultProjectPolicy()`.
- The profile handler test uses the template `T {{mr.title}} {{profile_guidance}}`. `renderReviewPrompt` only substitutes placeholders, so `use node` appears through `{{profile_guidance}}`.
- `REV-01` is what this plan delivers. `REQUIREMENTS.md` was not edited. The plan's finish steps name the spec checkbox and `STATE.md`, not that file.
- `git diff --stat 5cbfbd0..HEAD -- src/core src/adapters/engine` is empty.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Spread `defaultProjectPolicy` instead of calling it**
- **Found during:** Task 3 (golden parity test)
- **Issue:** The plan writes `defaultProjectPolicy()`. The export in `src/core/policy` is a const object.
- **Fix:** The parity test copies the object and overrides the case fields. Legacy policy behavior is unchanged.
- **Files modified:** `src/entrypoints/parity/review-parity.test.ts`
- **Verification:** All four parity cases passed `assert.deepEqual`
- **Committed in:** `ec5cbf4`

---

**Total deviations:** 1 auto-fixed (1 blocking)
**Impact on plan:** The parity test uses the real default policy object. No legacy code changed.

## TDD Gate Compliance

Task 1 tests were written first and failed because `src/worker/handlers/review/index.ts` was missing. The plan's `<done>` line requires one commit per task, so the red run was not a separate `test(...)` commit. Task 1 and Task 2 are `feat` commits. Task 3 is the `test` commit `ec5cbf4`.

## Issues Encountered

None in the files this plan was allowed to edit.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Phase 4 plans 04-01, 04-02, and 04-03 are complete. Ready for phase 5 (describe and reply).
- The parity test `deepEqual`s the legacy `ReviewResult` for `single-unit-dedup`, `lenient-drops-minor`, `partial-failure`, and `bad-json-then-valid`. Request counts are equal on both sides.
- Follow-up, outside this plan's file list: `test/integration/worker-transport.test.ts` still imports `emptyPrompts`. That file is not in `npm test` or `tsc`. `emptyPrompts` was removed from `providers.ts` as the plan required.
- Follow-up, unchanged and not fixed here: `GitWorkspaceProvider` still calls `gitEnv(process.env)` on every git command.

## Tests Added

- `src/worker/handlers/review/handle-review.test.ts` — 15
- `src/entrypoints/parity/review-parity.test.ts` — 4

## Self-Check: PASSED

- All 8 source files from this plan exist on disk.
- Commits `495b39a`, `e6f686d`, and `ec5cbf4` are in `git log`.

---

*Phase: 04-review-handler*
*Completed: 2026-12-16*
