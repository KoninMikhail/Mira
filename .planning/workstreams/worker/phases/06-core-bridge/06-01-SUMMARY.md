---
phase: 06-core-bridge
plan: "01"
subsystem: core-bridge
tags: [core, dispatch, execution, vcs, routes]

requires:
  - phase: 05-assistant-handlers
    provides: registered review, describe, and reply handlers
  - phase: 01-contracts
    provides: validateCommand, DiffRefs, and ROUTE_NAME_PATTERN
provides:
  - VcsReader.getDiffRefs and a FakeVcsReader that records the request
  - CommandLedger, CommandBus, and CoreLogger types
  - readExecutionSettings and executionModeFor, default mode inline
  - buildCommand, command ids, and createRouteSelector
affects: [06-02, 06-03]

tech-stack:
  added: []
  patterns:
    - "buildCommand returns validateCommand output, so a bad command fails in core."
    - "Unset route-hint fields are omitted so exactOptionalPropertyTypes stays valid."

key-files:
  created:
    - src/core/dispatch/types.ts
    - src/core/dispatch/build-command.ts
    - src/core/dispatch/build-command.test.ts
    - src/core/dispatch/fixtures.ts
    - src/core/dispatch/route-selection.ts
    - src/core/dispatch/route-selection.test.ts
    - src/core/dispatch/index.ts
    - src/config/execution.ts
    - src/config/execution.test.ts
  modified:
    - src/core/ports/index.ts
    - src/core/ports/fakes.ts
    - src/core/ports/ports.test.ts
    - src/adapters/vcs/gitlab/reader.ts

key-decisions:
  - "GitLab MrDiffRefs is an alias of contract DiffRefs. Callers keep the old name."
  - "MIRA_EXECUTION defaults to inline. An empty project list applies the configured mode to every project."
  - "createRouteSelector omits unset hint fields instead of assigning undefined."

patterns-established:
  - "Dispatch helpers live in src/core/dispatch and do not import src/worker."
  - "Missing values use a local isPresent (value !== undefined)."

requirements-completed: [BRG-01]

duration: 12min
completed: 2026-12-16
---

# Phase 6 Plan 01: Core Bridge Blocks Summary

**Core can read MR diff refs, parse execution settings that default to inline, build a validated worker command, and pick a route and model per project**

## Performance

- **Duration:** 12 min
- **Started:** 2026-12-16T09:10:02Z
- **Completed:** 2026-12-16T09:22:00Z
- **Tasks:** 5 (Task 0 was a precondition gate and produced no commit)
- **Files modified:** 13

## Accomplishments

- `VcsReader.getDiffRefs` returns `DiffRefs | undefined`. `FakeVcsReader` seeds refs, records the request, and can reject. GitLab `MrDiffRefs` is now `DiffRefs`.
- Core ports include `CommandLedger`, `CommandBus`, and the ledger record types. `CoreLogger` is the only type in `src/core/dispatch/types.ts`.
- `readExecutionSettings` defaults to `{ mode: 'inline', projects: empty, defaultRoute: 'default', sweepMs: 5000, graceMs: 30000 }` and throws on an illegal mode, route, or integer. `executionModeFor` keeps other projects on `inline` when the project list is non-empty.
- `buildCommand` maps MR context onto a worker command and returns `validateCommand`. Command ids cover reviews, explicit triggers, and notes. `retryCommand` bumps attempt and dates without mutating the input.
- `createRouteSelector` uses the catalog when present and the execution defaults otherwise.

## Task Commits

Each task was committed atomically:

1. **Task 1: getDiffRefs on the VcsReader port** - `faec582` (feat)
2. **Task 2: Ledger and bus types** - `f44e36a` (feat)
3. **Task 3: Execution settings** - `31d05be` (feat)
4. **Task 4: Command builder** - `9edb399` (feat)
5. **Task 5: Route selection** - `13c8d19` (feat)

**Plan metadata:** the docs commit that adds this summary.

## Files Created/Modified

- `src/core/ports/index.ts` - `getDiffRefs`, ledger types, `CommandBus`, re-exported `DiffRefs`
- `src/core/ports/fakes.ts` - `FakeVcsReader.getDiffRefs`
- `src/core/ports/ports.test.ts` - missing refs, seeded refs, and failure
- `src/adapters/vcs/gitlab/reader.ts` - `MrDiffRefs = DiffRefs`
- `src/core/dispatch/types.ts` - `CoreLogger`
- `src/config/execution.ts` - `readExecutionSettings` and `executionModeFor`
- `src/config/execution.test.ts` - the 14 env and mode rows
- `src/core/dispatch/fixtures.ts` - sample MR, refs, policy, job, and review key
- `src/core/dispatch/build-command.ts` - command builder, ids, snapshot, retry
- `src/core/dispatch/build-command.test.ts` - the 11 builder cases
- `src/core/dispatch/route-selection.ts` - `createRouteSelector`
- `src/core/dispatch/route-selection.test.ts` - the 7 route and model rows
- `src/core/dispatch/index.ts` - re-exports builder, logger, and route selector; not the fixtures

## Decisions Made

- `MrDiffRefs` stays as a name so `main.ts` and the GitLab barrel compile unchanged. The type is the contract `DiffRefs`.
- `readExecutionSettings({})` leaves `defaultModel` off the object. A whitespace-only `MIRA_WORKER_DEFAULT_MODEL` does the same.
- `samplePolicy` copies `reviewOn`, `decomposition`, and `contextBudget` so a fixture cannot mutate `defaultProjectPolicy`.
- Route hints pass only the fields that are present. `resolvePinnedRoute` still treats a blank model as unset.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Omitted unset route-hint fields**
- **Found during:** Task 5 (route selection)
- **Issue:** Passing `{ route: hint.route, model }` failed `exactOptionalPropertyTypes` because `ProjectRouteHint.route` and `.model` are optional and readonly. Assigning `undefined` is not allowed, and the properties cannot be written after construction.
- **Fix:** The request object spreads `route` and `model` only when `isPresent` says they are set. Blank policy models stay omitted, which `resolvePinnedRoute` already treats as unset.
- **Files modified:** `src/core/dispatch/route-selection.ts`
- **Verification:** `npm run typecheck` passed. All 7 route-selection tests passed, including the catalog default model and `model-not-allowed`.
- **Committed in:** `13c8d19`

---

**Total deviations:** 1 auto-fixed (1 blocking)
**Impact on plan:** Same selection results as the spec. No files outside the plan list were edited.

## TDD Gate Compliance

The plan frontmatter is `type: tdd`. Tasks 1 and 3–5 are `tdd="true"`. Tests were written first and failed for the expected reason (`getDiffRefs is not a function`, or the new module was missing). Task 2 is types only and has no test, as the plan says. Each task's `<done>` line requires one commit, and PLAN-CONVENTIONS says one commit per task, so the red run was not a separate `test(...)` commit.

## Issues Encountered

None in the files this plan was allowed to edit.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Ready for 06-02 (command ledger). The port types are in `src/core/ports/index.ts`. No ledger implementation yet.
- `MIRA_EXECUTION` unset still means `inline`. Nothing in this plan changes the running review path.
- Follow-up, unchanged and not fixed here: `GitWorkspaceProvider` still calls `gitEnv(process.env)` on every git command.
- `test/integration/worker-transport.test.ts` was not modified.
- `src/core` has no import from `src/worker`.

## Tests Added

- `src/core/ports/ports.test.ts` — 3
- `src/config/execution.test.ts` — 14
- `src/core/dispatch/build-command.test.ts` — 11
- `src/core/dispatch/route-selection.test.ts` — 7

Suite count went from 757 to 792.

## Self-Check: PASSED

- Created files exist: `src/core/dispatch/types.ts`, `src/core/dispatch/build-command.ts`, `src/core/dispatch/build-command.test.ts`, `src/core/dispatch/fixtures.ts`, `src/core/dispatch/route-selection.ts`, `src/core/dispatch/route-selection.test.ts`, `src/core/dispatch/index.ts`, `src/config/execution.ts`, `src/config/execution.test.ts`.
- Commits `faec582`, `f44e36a`, `31d05be`, `9edb399`, and `13c8d19` are in `git log`.

---

*Phase: 06-core-bridge*
*Completed: 2026-12-16*
