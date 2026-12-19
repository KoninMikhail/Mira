---
phase: 04-review-handler
plan: "01"
subsystem: review-handler
tags: [worker, partition, aggregate, normalize, findings]

requires:
  - phase: 03-llm-workspace
    provides: createLlmRunner wired in the worker entrypoint
provides:
  - Worker copies of glob, partition, aggregate, fingerprint, normalize, order, and validate-findings
  - ReviewUnitContext with flattened mrIid and headSha
  - promptMrView, stripWrappingFence, and parseReviewText
affects: [04-02, 04-03]

tech-stack:
  added: []
  patterns:
    - "Copied review modules keep their comments and behavior. Only imports and the named context fields change."
    - "Worker review code imports src/worker and src/contracts. It does not import core or adapters."

key-files:
  created:
    - src/worker/handlers/review/types.ts
    - src/worker/handlers/review/glob.ts
    - src/worker/handlers/review/partition.ts
    - src/worker/handlers/review/partition.test.ts
    - src/worker/handlers/review/aggregate.ts
    - src/worker/handlers/review/aggregate.test.ts
    - src/worker/handlers/review/fingerprint.ts
    - src/worker/handlers/review/fingerprint.test.ts
    - src/worker/handlers/review/normalize.ts
    - src/worker/handlers/review/normalize.test.ts
    - src/worker/handlers/review/order.ts
    - src/worker/handlers/review/validate-findings.ts
    - src/worker/handlers/review/validate-findings.test.ts
    - src/worker/shared/render-template.ts
  modified: []

key-decisions:
  - "ReviewUnitContext flattens mrIid and headSha. PromptMrView stays in shared/render-template.ts."
  - "Copied tests import the concrete file. This folder has no barrel."
  - "The sqlite fingerprint comparison was not copied, because worker code cannot import adapters."

patterns-established:
  - "buildUnitContext copies mr fields and adds ci only when the parent has it."
  - "parseReviewText strips one wrapping fence, then validateFindings."

requirements-completed: []

duration: 9min
completed: 2026-12-16
---

# Phase 4 Plan 01: Pure Review Module Copy Summary

**Worker review handler holds behavior-identical copies of partition, aggregate, normalize, order, and findings validation, plus parseReviewText**

## Performance

- **Duration:** 9 min
- **Started:** 2026-12-16T07:54:38Z
- **Completed:** 2026-12-16T08:04:00Z
- **Tasks:** 4 (Task 0 was a precondition gate and produced no commit)
- **Files modified:** 14

## Accomplishments

- `src/worker/handlers/review/` now has the pure review modules and their tests. `src/core` and `src/adapters` are unchanged.
- `ReviewUnitContext` carries `mrIid`, `headSha`, title, description, branches, changed files, diff, and optional CI.
- `parseReviewText` accepts a fenced JSON review, rejects non-JSON, and rejects a payload that fails the findings schema.
- Test count went from 663 to 698. The new tests are 35.

## Task Commits

Each task was committed atomically:

1. **Task 1–2: Unit context, render-template slice, partition, and glob** - `2a85e63` (feat)
2. **Task 3: Aggregate, fingerprint, normalize, and order** - `ae81bbb` (feat)
3. **Task 4: Findings validation and parseReviewText** - `ce174ba` (feat)

**Plan metadata:** pending docs commit for this summary.

## Files Created/Modified

- `src/worker/handlers/review/types.ts` - `ReviewUnitContext`, `ReviewUnit`, `FileDiffSection`
- `src/worker/shared/render-template.ts` - `PromptMrView`, `promptMrView`, `stripWrappingFence`
- `src/worker/handlers/review/glob.ts` - verbatim glob matcher
- `src/worker/handlers/review/partition.ts` - partition with flattened unit context
- `src/worker/handlers/review/partition.test.ts` - copied tests with flattened fixtures
- `src/worker/handlers/review/aggregate.ts` - copied aggregator
- `src/worker/handlers/review/aggregate.test.ts` - copied aggregate tests
- `src/worker/handlers/review/fingerprint.ts` - copied finding fingerprint
- `src/worker/handlers/review/fingerprint.test.ts` - copied fingerprint tests, without the sqlite import
- `src/worker/handlers/review/normalize.ts` - copied normalizer
- `src/worker/handlers/review/normalize.test.ts` - copied normalize tests
- `src/worker/handlers/review/order.ts` - copied severity order
- `src/worker/handlers/review/validate-findings.ts` - copied schema validation plus `parseReviewText`
- `src/worker/handlers/review/validate-findings.test.ts` - copied validation tests plus three parse cases

## Decisions Made

- `PromptMrView` is declared in `src/worker/shared/render-template.ts`. Review unit types import it. Plan 04-02 adds the rest of that file.
- `buildUnitContext` copies `mrIid`, `headSha`, title, description, branches, the unit's files, and diff, and copies `ci` when the parent has it.
- Copied modules still use `es-toolkit` where the originals do. They were not rewritten.
- `REV-01` stays open. Plans 04-02 and 04-03 also list it, and the requirement includes the handler and the parity test.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Tests import concrete modules instead of a barrel**
- **Found during:** Task 2 (partition tests) and Task 3 (aggregate tests); Task 4 did the same for validation
- **Issue:** The originals import `./index.ts`. This plan does not create a barrel, and `index.ts` is not in `files_modified`.
- **Fix:** `partition.test.ts` imports `./glob.ts` and `./partition.ts`. `aggregate.test.ts` imports `./aggregate.ts`. `validate-findings.test.ts` imports `./validate-findings.ts`.
- **Files modified:** the three test files above
- **Verification:** `npm test` passed (698 tests)
- **Committed in:** `2a85e63`, `ae81bbb`, `ce174ba`

**2. [Rule 3 - Blocking] Metadata assertion reads `headSha`, not `job.mrIid`**
- **Found during:** Task 2
- **Issue:** The plan names `unit.context.job.mrIid`. The copied test asserts `context.job.headSha`.
- **Fix:** The fixture drops `projectId` and lifts `mrIid` and `headSha`. The assertion is `context.headSha`.
- **Files modified:** `src/worker/handlers/review/partition.test.ts`
- **Verification:** the partition tests pass
- **Committed in:** `2a85e63`

**3. [Rule 2 - Missing Critical] Dropped the sqlite fingerprint comparison**
- **Found during:** Task 3
- **Issue:** `fingerprint.test.ts` dynamically imports `src/adapters/store/sqlite/fingerprint.ts`. Worker code may import only `src/worker` and `src/contracts`. That import is not from core, so the plan's stop rule did not fire, and the layer rule forbids keeping it.
- **Fix:** Removed that one test. The two behavior tests of `findingFingerprint` remain.
- **Files modified:** `src/worker/handlers/review/fingerprint.test.ts`
- **Verification:** `npm run lint` and `npm test` passed
- **Committed in:** `ae81bbb`

---

**Total deviations:** 3 auto-fixed (2 blocking, 1 missing critical)
**Impact on plan:** The copies stay inside the worker layer. No core or adapter file changed.

## Issues Encountered

None in the files this plan was allowed to edit.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Ready for 04-02 (shared templates, system prompts, fs prompt catalog).
- `src/worker/shared/render-template.ts` has `PromptMrView`, `promptMrView`, and `stripWrappingFence`. Plan 04-02 adds the rest.
- Follow-up, unchanged and not fixed here: `GitWorkspaceProvider` still calls `gitEnv(process.env)` on every git command.
- `git diff --stat HEAD~4 -- src/core src/adapters` was empty after the Task 4 commit. `rg` found no `../../../core` import under `src/worker`.

## Self-Check: PASSED

- All 14 created source files exist on disk.
- Commits `2a85e63`, `ae81bbb`, and `ce174ba` are in `git log`.

---

*Phase: 04-review-handler*
*Completed: 2026-12-16*
