---
phase: 01-remove-inline-model
plan: "02"
subsystem: core
tags: [dispatch, worker, postgres, breaking-change]

requires:
  - phase: 01-remove-inline-model
    provides: frozen review goldens, legacy engine port shim, and ThreadMessage threads from plan 01-01
provides:
  - Startup rejects every execution mode except worker dispatch
  - Review and assistant paths only prepare a command and dispatch it
  - Shadow comparison and abandonOpen are gone from the ledger and the result handler
affects: [01-03, core-phase-2]

tech-stack:
  added: []
  patterns:
    - "api and orchestrator open the worker bridge and require MIRA_STORE=postgres"
    - "A review that is not ready waits, then gives up; a bus failure is left for the sweeper"
    - "Postgres shadow columns stay in the schema and are ignored when a row is mapped"

key-files:
  created:
    - src/core/dispatch/review-dispatch.ts
  modified:
    - src/config/execution.ts
    - src/entrypoints/main.ts
    - src/entrypoints/worker-bridge.ts
    - src/core/orchestrator/pipeline.ts
    - src/core/dispatch/assistant-dispatch.ts
    - src/core/assistant/handle-note.ts
    - src/core/orchestrator/handle-result.ts
    - src/core/ports/index.ts
    - src/adapters/store/postgres/command-ledger.ts

key-decisions:
  - "phase 0 shadow evidence waived by user"
  - "Inline and shadow modes are rejected, not preserved"
  - "RM-01 is not finished by this plan alone, so requirements-completed stays empty"
  - "STATE.md was not updated; phase 0 was not marked complete and worker current_phase was not set"

patterns-established:
  - "Pattern: readExecutionSettings returns route, model, and sweeper timings only"
  - "Pattern: createReviewDispatch and createAssistantDispatch talk only to the worker dispatcher"

requirements-completed: []

duration: 22min
completed: 2026-12-16
---

# Phase 1 Plan 02: Dispatch-only execution Summary

**Core always dispatches review and assistant work to the worker; any other execution mode fails at startup, and shadow comparison is gone**

## Performance

- **Duration:** 22 min
- **Started:** 2026-12-16T16:11:00Z
- **Completed:** 2026-12-16T16:32:39Z
- **Tasks:** 5 (Task 0 gate plus 4 code tasks)
- **Files modified:** 31

## Accomplishments

- `MIRA_EXECUTION` other than empty or `worker`, and any non-blank `MIRA_EXECUTION_PROJECTS`, throw at startup. api and orchestrator require `MIRA_STORE=postgres` and an open worker bridge.
- The review pipeline is prepare then dispatch. The assistant path always dispatches. Core no longer builds an inline engine.
- Shadow comparison, `recordShadow`, and `abandonOpen` are removed. The Postgres columns remain and are not read.

## Task Commits

Each task was committed atomically, except Task 1, which landed in two commits (see Deviations):

1. **Task 1: Settings without modes; bridge always open; abandon removed** - `9184eae` and `cc6e68b` (refactor)
2. **Task 2: Review path is prepare then dispatch** - `fa07c57` (refactor)
3. **Task 3: Assistant path always dispatches** - `0ecd32d` (refactor)
4. **Task 4: Remove shadow comparison and abandonOpen** - `185f41f` (refactor)

**Plan metadata:** this commit (`docs(planning): summarize core 01-02 dispatch-only execution`)

## Files Created/Modified

- `src/config/execution.ts` - settings are route, model, sweep, and grace; retired env values throw
- `src/config/execution.test.ts` - the behavior table, including the raw value `Shadow`
- `src/entrypoints/worker-bridge.ts` - no `modeFor`; the open log is routes only
- `src/entrypoints/main.ts` - bridge for api and orchestrator; no inline engine, MCP, or checkout
- `src/core/dispatch/review-dispatch.ts` - maps dispatcher outcomes; `no-diff-refs` is `not-ready`
- `src/core/orchestrator/pipeline.ts` - waits on `not-ready`, warns on bus failure, otherwise dispatches
- `src/core/dispatch/assistant-dispatch.ts` - always dispatches; skip only for `no-diff-refs`
- `src/core/assistant/handle-note.ts` - dispatch only; publish and description rewrite stay out
- `src/core/orchestrator/handle-result.ts` - no shadow branch
- `src/core/ports/index.ts` - `ExecutionMode`, `ShadowSide`, `recordShadow`, and `abandonOpen` removed
- `src/adapters/store/postgres/command-ledger.ts` - mapping ignores leftover shadow columns
- `src/adapters/store/postgres/schema.ts` - unchanged; `shadow_inline` and `shadow_worker` stay
- Deleted: `review-execution.ts`, `shadow.ts`, `abandon-commands.ts`, and their tests

## Decisions Made

- phase 0 shadow evidence waived by user. `00-01-SUMMARY.md` was not created and no production count was invented.
- Inline and shadow are not kept as working modes.
- `requirements-completed` stays empty. Plan 01-03 still removes the engine ports, so RM-01 is not done here.
- Worker `STATE.md` `current_phase` was not set. Phase 0 was not marked complete.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Command sweeper spy still named removed ledger methods**

- **Found during:** Task 4
- **Issue:** `command-sweeper.test.ts` still stubbed `recordShadow` and `abandonOpen`, so typecheck failed after the port change.
- **Fix:** Dropped those two methods from the spy.
- **Files modified:** `src/core/orchestrator/command-sweeper.test.ts`
- **Commit:** `185f41f`

**2. [Rule 3 - Blocking] Task 1 staging committed only the deletions**

- **Found during:** Task 1
- **Issue:** `git add` included paths already removed by `git rm`, aborted, and the commit contained only `abandon-commands.ts` and its test.
- **Fix:** A second commit holds the settings, bridge, and startup checks. The first commit keeps the plan subject. Neither commit was amended.
- **Files modified:** `src/config/execution.ts`, `src/config/execution.test.ts`, `src/entrypoints/worker-bridge.ts`, `src/entrypoints/main.ts`, `src/core/orchestrator/index.ts`
- **Commit:** `cc6e68b` (`9184eae` is the deletion commit)

### Waived check

**3. Task 0 check 2 waived by the user**

- **Found during:** Task 0
- **Issue:** `.planning/workstreams/core/milestones/v1.0-phases/00-start-gate/00-01-SUMMARY.md` does not exist, so `open_shadow = 0` has no match.
- **Fix:** None. The file was not created.
- **Recorded:** phase 0 shadow evidence waived by user
- **Checks 1, 3, 4, and 5:** passed before Tasks 1–4.

### Verification notes

**4. `rg -i shadow` still matches the retired-value fixture**

- **Found during:** plan verification
- **Issue:** The behavior table requires the test to pass `MIRA_EXECUTION: 'Shadow'` and expect that raw text in the error. Those two lines match a case-insensitive shadow search.
- **Fix:** Not applied. Removing the literal would drop the required assertion. Comments and the test title no longer contain the word. Remaining matches are that fixture, the schema DDL, and the Postgres test fixtures (null columns plus one stored object).
- **`rg abandon` in `src`:** no match.
- **`createEngine`, `contextBuilder`, `ReviewExecution`, `executionModeFor`, `recordShadow`, `abandonOpen`, `shadow-recorded`:** no match in `src`.
- **`MIRA_EXECUTION` outside `src/config/execution*`:** only the deprecated-env warning in `src/entrypoints/main.ts`.

**5. Named booleans instead of an inline store expression**

- **Found during:** Task 1
- **Issue:** The plan's inline `MIRA_STORE` expression would add an oxlint hoist warning.
- **Fix:** `storeMode()` plus named booleans. Empty or `worker` still pass; api and orchestrator still require postgres.

### TDD Gate Compliance

The plan frontmatter is `type: tdd` and the code tasks set `tdd="true"`. Each `<done>` line requires one commit subject. There is no separate `test(...)` commit before a `feat(...)` commit. RED and GREEN live in the same commit per task.

---

**Total deviations:** 1 waived check, 2 blocking fixes, 2 verification notes, 1 TDD commit-shape note
**Impact on plan:** Inline and shadow modes are gone. The second Task 1 commit carries the required `BREAKING CHANGE` footer.

## Issues Encountered

`src/adapters/llm/cursor/cursor-runner.test.ts` ("abort during a run cancels and closes the agent") failed once during Task 1 and passed on the next run. It was left unchanged.

## User Setup Required

None - no external service configuration required.

## Known Stubs

None. The unused `shadow_inline` and `shadow_worker` columns are retained DDL, not unread product data.

## Test counts

| Point | Tests | Pass | Fail | Skipped |
| --- | ---: | ---: | ---: | ---: |
| Before this plan | 1148 | 1147 | 0 | 1 |
| After Task 1 | 1137 | 1136 | 0 | 1 |
| After Task 2 | 1129 | 1128 | 0 | 1 |
| After Task 3 | 1120 | 1119 | 0 | 1 |
| After Task 4 | 1107 | 1106 | 0 | 1 |

`npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` exited 0 after Task 4.

## Next Phase Readiness

Ready for `01-03`. That plan still removes the engine ports. RM-01 is not complete.

## Self-Check: PASSED

- FOUND: `src/core/dispatch/review-dispatch.ts`
- FOUND: `src/config/execution.ts`
- ABSENT: `src/core/dispatch/shadow.ts`
- ABSENT: `src/core/dispatch/review-execution.ts`
- ABSENT: `src/core/orchestrator/abandon-commands.ts`
- FOUND: `9184eae`
- FOUND: `cc6e68b`
- FOUND: `fa07c57`
- FOUND: `0ecd32d`
- FOUND: `185f41f`

## Task 0 results

1. Pass. `src/adapters/engine/legacy-ports.ts` exists. `expectedRequests` is present in `src/entrypoints/parity/fixtures/review-cases.ts`.
2. Waived. phase 0 shadow evidence waived by user.
3. Pass. `createReviewExecution`, `createAssistantDispatch`, `executionModeFor`, `modeFor`, `abandonOpenCommands`, `shadow-recorded`, and `loadCiEvidence` were present before the later tasks removed the ones this plan deletes.
4. Pass. `recordingLogger` and `resultHarness` are in `src/core/dispatch/test-support.ts`.
5. Pass. `npm run typecheck`, `npm run lint`, and `npm test` exited 0 (1148 tests, 1147 pass, 1 skipped, 0 fail).

---

*Phase: 01-remove-inline-model*
*Completed: 2026-12-16*
