---
phase: 02-remove-execution-logic
plan: "02"
subsystem: core
tags: [findings, dispatch, lint, layer-boundaries]

requires:
  - phase: 02-remove-execution-logic
    provides: contract imports and the deleted HTTP model adapters from plan 02-01
  - phase: worker-04-review-handler
    provides: partition, aggregate, normalize, and validate-findings owners
  - phase: worker-03-llm-workspace
    provides: git workspace checkout, mirror, and GC owners
provides:
  - Core no longer contains context, partition, aggregate, normalize, or findings validation
  - Publishers still order findings through src/core/findings/order.ts
  - DEFAULT_MAX_FINDINGS lives in src/core/dispatch
  - mira/layer-boundaries rejects model SDKs and child_process from core
affects: [core-phase-3, core-phase-4]

tech-stack:
  added: []
  patterns:
    - "Finding order for publication stays in core; review execution stays in the worker"
    - "The findings cap is a dispatch constant, not a normalize export"
    - "Core may not import node:child_process, child_process, or a model SDK"

key-files:
  created:
    - src/core/findings/order.test.ts
  modified:
    - src/core/findings/index.ts
    - src/core/dispatch/build-command.ts
    - src/core/dispatch/index.ts
    - src/entrypoints/worker-bridge.ts
    - src/core/domain/index.ts
    - scripts/lint/oxlint-plugin.mjs
    - scripts/lint/oxlint-plugin.test.mjs

key-decisions:
  - "orderFindings stays in core because the GitLab and log publishers import it"
  - "DEFAULT_MAX_FINDINGS moved to src/core/dispatch/build-command.ts and is re-exported from dispatch/index.ts"
  - "ReviewContext and ReviewUnit were deleted from core domain; the worker has its own ReviewUnit"
  - "Writing .mira/context.json is dropped; it has no runtime owner"
  - "RM-02's removal list is done. Phase 0 was not marked complete. Worker STATE current_phase was not changed"

patterns-established:
  - "Pattern: core lint forbids child_process and model SDK bare specifiers, plus the worker-adapter layer"

requirements-completed: [RM-02]

duration: 13min
completed: 2026-12-16
---

# Phase 2 Plan 02: Remove execution logic Summary

**Core no longer builds checkouts, partitions, aggregates, or normalizes findings; the worker owns that work, and lint keeps it from coming back**

## Performance

- **Duration:** 13 min
- **Started:** 2026-12-16T17:41:00Z
- **Completed:** 2026-12-16T17:54:00Z
- **Tasks:** 5/5 (Task 0 was a precondition check)
- **Files modified:** 8 code files created or edited, plus the deleted trees

## Accomplishments

- Ported publisher finding order into `src/core/findings/order.test.ts` and deleted `validateFindings`.
- Deleted `src/core/partition`, `src/core/aggregate`, `src/core/normalize`, and `src/core/context`.
- Moved `DEFAULT_MAX_FINDINGS` (50) to dispatch. `worker-bridge.ts` imports it from there.
- `mira/layer-boundaries` now rejects `node:child_process`, `child_process`, `openai`, `@anthropic-ai/sdk`, `@cursor/sdk`, `@opencode/sdk`, and `worker-adapter` imports from core.

## Task Commits

Each task was committed atomically:

1. **Task 1: Port the findings-ordering test, then remove validateFindings** - `2025529` (refactor)
2. **Task 2: Remove partition and aggregate** - `227652a` (refactor)
3. **Task 3: Remove normalize and relocate DEFAULT_MAX_FINDINGS** - `bbbd506` (refactor)
4. **Task 4: Remove the context tree** - `1320350` (refactor)
5. **Task 5: Lock the boundary in lint** - `8ff2387` (build)

**Plan metadata:** this commit (`docs(planning): summarize core 02-02 removal of execution logic`)

## Files Created/Modified

- `src/core/findings/order.test.ts` - orders findings by severity, path, then line
- `src/core/findings/index.ts` - exports only the order helpers
- `src/core/findings/validateFindings.ts` and `findings.validate.test.ts` - deleted
- `src/core/partition/**` and `src/core/aggregate/**` - deleted
- `src/core/normalize/**` - deleted
- `src/core/dispatch/build-command.ts` and `index.ts` - define and export `DEFAULT_MAX_FINDINGS`
- `src/entrypoints/worker-bridge.ts` - imports the cap from dispatch
- `src/core/context/**` - deleted
- `src/core/domain/index.ts` - `ReviewContext` and `ReviewUnit` removed; import kept is `TriggerKind`
- `scripts/lint/oxlint-plugin.mjs` and `oxlint-plugin.test.mjs` - core boundary lock

## Decisions Made

`order.ts` stays. Both publishers still import `orderFindings`.

`DEFAULT_MAX_FINDINGS` had one core importer, `src/entrypoints/worker-bridge.ts`. The worker keeps its own copy in `src/worker/handlers/review/normalize.ts`. The comment in `src/contracts/worker/context.ts` still names the constant and was left as-is.

`ReviewContext` and `ReviewUnit` had no remaining importer in core after the context tree was deleted. The worker's `ReviewUnit` is a separate type in `src/worker/handlers/review/types.ts`.

`.mira/context.json` is the dropped behavior from the plan. No worker test was required for it.

RM-02 is recorded complete. Plan 02-01 left it open until this plan removed context, partition, aggregate, normalize, and findings validation. Those trees are gone, and the lint rule covers the import half of the workstream definition of done. Phase 0 is not marked complete. The roadmap phase checkbox is unchanged. Worker `STATE.md` was not edited.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Kept a private glob matcher in normalize until that module was deleted**
- **Found during:** Task 2
- **Issue:** `src/core/normalize/normalize.ts` imported `matchesAny` from `src/core/partition/glob.ts`. Deleting partition first would fail typecheck while normalize and its tests still existed.
- **Fix:** Copied the matcher into `normalize.ts` as private functions, deleted partition and aggregate, then deleted the copy with normalize in Task 3.
- **Files modified:** `src/core/normalize/normalize.ts` (temporary), then the whole `src/core/normalize/` tree
- **Verification:** typecheck, lint, and test passed after Task 2 and again after Task 3
- **Commit:** `227652a`, removed in `bbbd506`

### Recorded and continued

- Task 0 pipeline grep matches `partitionVersion` on the idempotency key. That field is not a call into the deleted partition module.
- `src/adapters/llm/cursor/glob.ts` still has a comment that says it was copied from `src/core/partition/glob.ts`. It does not import core. The comment was left in place.
- Names such as `partitionReview`, `aggregateResults`, `normalizeFindings`, `validateFindings`, `matchesAny`, and `gcWorkspaces` still exist under `src/worker` and `src/adapters/workspace`. Those are the owners. Core does not import them.
- A worker file importing `src/adapters/llm` stays forbidden by the existing `worker` → `worker-adapter` rule. This plan did not relax that. The new test shows a worker file may import `node:child_process` and the model SDKs.
- The order test includes the aggregate fixture pair (`critical:src/a.ts:5` before `minor:src/z.ts:1`) and also a major finding plus path and line ties, so the three-key order is asserted.

## Authentication Gates

None.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Test counts

| Point | Tests | Pass | Fail | Skipped |
| --- | ---: | ---: | ---: | ---: |
| Task 0 baseline | 1061 | 1060 | 0 | 1 |
| After Task 1 | 1055 | 1054 | 0 | 1 |
| After Task 2 | 1040 | 1039 | 0 | 1 |
| After Task 3 | 1032 | 1031 | 0 | 1 |
| After Task 4 | 1023 | 1022 | 0 | 1 |
| After Task 5 | 1024 | 1023 | 0 | 1 |

`npm run typecheck`, `npm run lint`, and `npm test` exited 0 before each commit. `npm run build` (`tsc -p tsconfig.json`) exited 0 after Task 5.

## Acceptance greps

- `rg -n "child_process" src/core` — no match.
- `rg -n "from 'openai'|@anthropic-ai/sdk|@cursor/sdk|@opencode/sdk" src/core` — no match.
- `rg -n "findings/order" src test` — `gitlab-publisher.ts` and `log-publisher.ts`.
- `src/core/findings/order.test.ts` exists.
- Remaining `core/partition` and `validateFindings` hits are the cursor glob comment and the worker `validateFindings` owner. No core import of the deleted trees remains.
- Worker rows in the plan tables were present before each deletion. The `context.json` row is the documented drop.

## Next Phase Readiness

Phase 2's two plans are committed. Phase 3 (typed delivery) is the next core plan and does not wait on this removal. Phase 0 stays open. The worker cutover blocker is unchanged.

## Self-Check: PASSED

- FOUND: `.planning/workstreams/core/milestones/v1.0-phases/02-remove-execution-logic/02-02-SUMMARY.md`
- FOUND: `2025529` `refactor(core): keep findings ordering, drop findings validation`
- FOUND: `227652a` `refactor(core): remove review partition and aggregation (worker owns them)`
- FOUND: `bbbd506` `refactor(core): remove findings normalization, relocate the max-findings cap`
- FOUND: `1320350` `refactor(core): remove the checkout and workspace context builder (worker owns it)`
- FOUND: `8ff2387` `build(lint): forbid model SDKs and child_process in core`
- FOUND: `src/core/findings/order.test.ts`
- `src/core/context`, `src/core/partition`, `src/core/aggregate`, and `src/core/normalize` are absent

---

*Phase: 02-remove-execution-logic*
*Completed: 2026-12-16*
