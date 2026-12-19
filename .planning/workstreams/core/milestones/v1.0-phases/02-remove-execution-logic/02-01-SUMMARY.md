---
phase: 02-remove-execution-logic
plan: "01"
subsystem: core
tags: [contracts, adapters, engine, unavailable-review]

requires:
  - phase: 01-remove-inline-model
    provides: core ports and config with no inline model path
  - phase: worker-01-contracts
    provides: the eleven review contract types in src/contracts/worker
provides:
  - Importers take the eleven contract types from src/contracts/worker
  - src/adapters/engine is deleted
  - Core unavailable-review only renders the operator note
affects: [core-phase-2-plan-02, core-phase-3]

tech-stack:
  added: []
  patterns:
    - "Contract domain types are imported from src/contracts/worker/index.ts"
    - "ReviewContext and ReviewUnit stay on src/core/domain until plan 02-02"
    - "Model and transport failure classification lives in the worker"

key-files:
  created: []
  modified:
    - src/core/domain/index.ts
    - src/core/unavailable-review.ts
    - src/core/unavailable-review.test.ts

key-decisions:
  - "ReviewContext and ReviewUnit stay because context-builder and partition still import them"
  - "The typed-delivery dev entrypoint is deleted in this plan so the build stays green"
  - "RM-02 is not marked complete: plan 02-02 still removes context, partition, aggregate, normalize, and findings validation"
  - "Phase 0 was not marked complete and worker STATE current_phase was not changed"

patterns-established:
  - "Pattern: do not re-export worker contract types from src/core/domain"

requirements-completed: []

duration: 10min
completed: 2026-12-16
---

# Phase 2 Plan 01: Remove HTTP model adapters Summary

**Contract types now come from the worker contracts, the HTTP model adapters are gone, and core only renders the unavailable-review note**

## Performance

- **Duration:** 10 min
- **Started:** 2026-12-16T17:29:00Z
- **Completed:** 2026-12-16T17:39:06Z
- **Tasks:** 3 committed (Tasks 1-3). Task 0 was a precondition check and has no commit.
- **Files modified:** 53 paths across the three commits

## Accomplishments

- 43 importers now take the eleven contract types from `src/contracts/worker/index.ts`. `src/core/domain/index.ts` no longer re-exports them.
- `src/adapters/engine` is gone, including the legacy port shim, the HTTP chat engines, and `render-prompt.ts`.
- `classifyUnavailableError` is gone. `UnavailableKind`, `UNAVAILABLE_REVIEW_NOTE`, `pickUnavailableReviewSummary`, `unavailableReviewResult`, and `isUnavailableReview` stay.

## Task Commits

1. **Task 1: Point contract domain-type imports at contracts** - `348bdb0` (refactor)
2. **Task 2: Remove the HTTP model adapters** - `f6d6d9e` (refactor)
3. **Task 3: Drop message-based failure classification** - `d6f5050` (refactor)

**Plan metadata:** this commit (`docs(planning): summarize core 02-01 removal of HTTP model adapters`)

## Files Created/Modified

- `src/core/domain/index.ts` - re-export of the eleven contract types removed; `ReviewContext` and `ReviewUnit` kept
- 43 importers - contract names moved to `src/contracts/worker/index.ts`; `JobKey`, `ReviewJob`, `ReviewContext`, and `ReviewUnit` stay on domain
- `src/adapters/engine/**` - deleted
- `src/entrypoints/typed-dev-deepseek.ts` and `typed-dev-deepseek.test.ts` - deleted so this phase still builds; Phase 3 already tolerates their absence
- `src/entrypoints/parity/render-parity.test.ts` and `assistant-parity.test.ts` - deleted with the renderer they imported
- `src/entrypoints/parity/review-parity.test.ts` and `fixtures/review-cases.ts` - kept
- `src/worker/shared/system-prompts.ts` and `src/adapters/llm/openai/openai-runner.ts` - provenance comments no longer name the deleted tree
- `src/core/unavailable-review.ts` - classifier and its regexes removed; note rendering kept
- `src/core/unavailable-review.test.ts` - classifier case removed
- `src/core/findings/order.ts` - not deleted; its import of `Finding` and `Severity` now comes from contracts

## Decisions Made

`ReviewContext` and `ReviewUnit` stay. `src/core/context/context-builder.ts` and `src/core/partition/partition.ts` still import them. Plan 02-02 deletes those modules.

The typed-delivery dev entrypoint was the only non-parity importer of `deepseek-direct.ts` outside the engine tree. It is removed here. Phase 3's deletion of the same files tolerates that.

RM-02 is not checked off. The requirement also covers `core/context`, `core/partition`, `core/aggregate`, `core/normalize`, and `core/findings/validateFindings.ts`, which plan 02-02 removes.

Phase 0 stays open. Worker `STATE.md` `current_phase` was not changed. There is no `00-01-SUMMARY.md` and no go decision was invented.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Reworded provenance comments that still named the deleted tree**
- **Found during:** Task 2 acceptance grep
- **Issue:** `rg -n "adapters/engine" src test` still matched comments in `src/worker/shared/system-prompts.ts` and `src/adapters/llm/openai/openai-runner.ts` after the tree was deleted.
- **Fix:** The comments now say the strings were copied from the retired HTTP chat engine, without that path.
- **Files modified:** `src/worker/shared/system-prompts.ts`, `src/adapters/llm/openai/openai-runner.ts`
- **Verification:** `rg -n "adapters/engine" src test` exits 1
- **Committed in:** `f6d6d9e`

### Left as specified

- Task 0 check 3 matches `src/entrypoints/typed-dev-deepseek.ts` because that file imported `ReviewEngine`. `src/entrypoints/main.ts` and `src/core` did not import the engine, so the check did not stop the plan. Task 2 deleted the dev entrypoint.
- `src/adapters/operator/mcp/server.ts` only names `ReviewEngine` in a comment. That comment stays.
- `renderAssistantPrompt` still exists on `src/worker/handlers/assistant-prompt.ts`. That is the worker helper, not the deleted adapter function. `renderPrompt`, `OpenAiChatEngine`, `DeepSeekDirect`, and `deepseek-direct` have no matches under `src` or `test`.
- The worker OpenAI entry point is `createOpenAiRunner`, not `export class OpenAiRunner`. `renderTemplate` in `src/worker/shared/render-template.ts` satisfied the Task 2 owner check.
- The codemod rewrote 43 files. The plan expected about 38. `src/core/domain/index.ts` was not in that list.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Test counts

| Point | Tests | Pass | Fail | Skipped |
| --- | ---: | ---: | ---: | ---: |
| Task 0 baseline | 1103 | 1102 | 0 | 1 |
| After Task 1 | 1103 | 1102 | 0 | 1 |
| After Task 2 | 1062 | 1061 | 0 | 1 |
| After Task 3 | 1061 | 1060 | 0 | 1 |

`npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` exited 0 after each code task. Build is `tsc -p tsconfig.json`.

## Acceptance greps

- `rg -n "from '.*adapters/engine" src test` — no match.
- `rg -n "adapters/engine" src test` — no match.
- `rg -n "classifyUnavailableError" src test` — no match.
- `rg -n "export type \{" src/core/domain/index.ts` — no match. The eleven-type re-export is gone.
- 31 remaining imports of `src/core/domain/index.ts` use only `JobKey`, `ReviewJob`, `ReviewContext`, or `ReviewUnit`.
- `src/adapters/engine` does not exist.
- `review-parity.test.ts` does not import the engine or `render-prompt`.

## Next Phase Readiness

Ready for `02-02-PLAN.md` (delete context, partition, aggregate, normalize, and findings validation; keep `order.ts`).

RM-02 stays open until that plan lands. Phase 0 stays open. The worker cutover blocker is unchanged.

## Self-Check: PASSED

- FOUND: `.planning/workstreams/core/milestones/v1.0-phases/02-remove-execution-logic/02-01-SUMMARY.md`
- FOUND: `348bdb0` `refactor(core): import worker contract types from contracts, not domain`
- FOUND: `f6d6d9e` `refactor: remove the HTTP model adapters (now owned by the worker)`
- FOUND: `d6f5050` `refactor(core): drop model failure classification, keep note rendering`
- `src/adapters/engine` is absent

---
*Phase: 02-remove-execution-logic*
*Completed: 2026-12-16*
