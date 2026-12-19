---
phase: 07-cutover
plan: "01"
subsystem: core-bridge
tags: [command-ledger, rollback, inline, postgres, runbook]

requires:
  - phase: 06-core-bridge
    provides: CommandLedger, result duplicate guard, worker bridge closed in inline mode
provides:
  - Contract rows 17-19 for CommandLedger.abandonOpen
  - abandonOpenCommands, which fails open rows and re-enqueues non-shadow reviews
  - Inline orchestrator startup call that cannot block boot
  - Operator runbook docs/05-operations/worker-cutover.md
affects: [07-02]

tech-stack:
  added: []
  patterns:
    - "globalAbandon defaults to true. A shared table passes false and skips rows 17-19."
    - "Inline orchestrator startup abandons open commands only when the bridge is closed and MIRA_STORE=postgres."

key-files:
  created:
    - src/core/orchestrator/abandon-commands.ts
    - src/core/orchestrator/abandon-commands.test.ts
    - docs/05-operations/worker-cutover.md
  modified:
    - src/adapters/store/command-ledger-contract.ts
    - src/adapters/store/postgres/command-ledger.test.ts
    - test/integration/worker-ledger.test.ts
    - src/core/orchestrator/index.ts
    - src/entrypoints/main.ts
    - docs/05-operations/README.md

key-decisions:
  - "The existing abandonOpen implementation matched 07-SPEC. No second method was added."
  - "A failed requeue is logged and the batch continues. requeued true is logged only after enqueue succeeds."
  - "Runbook gates keep the spec defaults under the column Default (pending decision) until 07-02 Task 3."

patterns-established:
  - "Pattern: rows 17-19 run on an exclusive ledger. The integration file sets globalAbandon false."

requirements-completed: [CUT-01]

duration: 12min
completed: 2026-12-16
---

# Phase 7 Plan 01: Inline Abandon and Cutover Runbook Summary

**An inline orchestrator start fails open worker commands, re-enqueues non-shadow reviews, and the cutover runbook records shadow, switch, rollback, and soak.**

## Performance

- **Duration:** 12 min
- **Started:** 2026-12-16T13:55:00Z
- **Completed:** 2026-12-16T14:07:26Z
- **Tasks:** 4 (Task 0 was already accepted)
- **Files modified:** 9

## Accomplishments

- Memory contract rows 17–19 pass. The shared Postgres integration run skips them with `abandonOpen needs an exclusive table` and still passes rows 1–16.
- `abandonOpenCommands` re-enqueues each abandoned non-shadow review and logs describe/reply for manual follow-up. A late result for an abandoned row is `duplicate` and is not published.
- The orchestrator runs that step only when the bridge is closed, mode is `inline`, and the store is Postgres. Failure logs `worker.abandon.failed` and startup continues.
- `docs/05-operations/worker-cutover.md` is linked from the operations index. Gate tables still say `Default (pending decision)`.

## Task Commits

Each task was committed atomically:

1. **Task 1: CommandLedger.abandonOpen contract** - `e94013e` (feat)
2. **Task 2: abandonOpenCommands** - `5f34f37` (feat)
3. **Task 3: inline orchestrator startup** - `f1a084c` (fix)
4. **Task 4: cutover runbook** - `0f182b9` (docs)

Task 0 was a precondition gate and has no commit.

## Files Created/Modified

- `src/adapters/store/command-ledger-contract.ts` - rows 17–19 and `globalAbandon` (default true)
- `src/adapters/store/postgres/command-ledger.test.ts` - fake-pool SQL and row mapping
- `test/integration/worker-ledger.test.ts` - `globalAbandon: false`
- `src/core/orchestrator/abandon-commands.ts` - abandon loop and requeue
- `src/core/orchestrator/abandon-commands.test.ts` - the ten behavior cases
- `src/core/orchestrator/index.ts` - exports `abandonOpenCommands`, `ABANDON_FAILURE`, `AbandonDeps`, `AbandonCounts`
- `src/entrypoints/main.ts` - inline startup call; `storeMode()` and `databaseUrl()`
- `docs/05-operations/worker-cutover.md` - shadow, parity, switch, rollback, soak
- `docs/05-operations/README.md` - contents link

## Test count

15 new unit tests: contract rows 17–19, two Postgres fake-pool tests, and ten `abandonOpenCommands` tests. `npm test` does not run `test/integration`.

## Decisions Made

- The port, memory ledger, and Postgres `abandonOpen` already matched 07-SPEC, including `FOR UPDATE SKIP LOCKED`. The contract locks that behavior. No second method was added.
- `requeued: true` is logged only when `enqueue` resolves. A rejection logs `worker.abandon_requeue_failed` and the loop continues. The review is still counted.
- Parity and soak thresholds in the runbook are the spec defaults. The column header is `Default (pending decision)` because 07-02 Task 3 has not confirmed them.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Task 1 could not go red**
- **Found during:** Task 1
- **Issue:** `abandonOpen` was already on the port, the memory ledger, the Postgres ledger, and the sweeper test double. A test that expected a missing method would not fail.
- **Fix:** Wrote rows 17–19 and the Postgres unit tests against the existing method. Did not reformat `recordShadow` and did not add a second `abandonOpen`.
- **Files modified:** contract, Postgres unit test, integration options
- **Verification:** Memory rows 17–19 passed with no change to the method body. Postgres unit tests passed against the existing SQL.
- **Committed in:** `e94013e`

**2. [Rule 3 - Blocking] oxlint rejected the plan's braced startup `if`**
- **Found during:** Task 3
- **Issue:** This repo's curly rule forbids braces around a single-statement `if` or `for-of`, and an `if` may contain only one `&&`.
- **Fix:** Named the guard `abandonInline` (`!isPresent(bridge) && execution.mode === 'inline' && storeMode() === 'postgres'`) and left the `try` unbraced under that `if`. `storeMode()` and `databaseUrl()` replace the inlined reads in `createStore` and `createStatusQuery`. The local `storeMode` const was removed so it does not shadow the function.
- **Files modified:** `src/entrypoints/main.ts`, `abandon-commands.test.ts` (unbraced `for-of`)
- **Verification:** `npm run lint` exit 0. The call is still the only `abandonOpenCommands(` in `main.ts`, before `runWorker`.
- **Committed in:** `f1a084c` and `5f34f37`

---

**Total deviations:** 2 auto-fixed (both Rule 3). Task 0 checks 5 and 6 were accepted by the orchestrator before this run and were not reopened.
**Impact on plan:** The shipped behavior matches 07-SPEC. No spec mismatch had to be fixed in the existing `abandonOpen`.

## Authentication Gates

None.

## TDD Gate Compliance

The plan is `type: tdd`, and each code task's `<done>` line is one commit. Task 1 could not produce a failing RED commit because `abandonOpen` already existed. Tests and the contract landed in `e94013e`. Task 2 tests and implementation landed together in `5f34f37`. There is no separate `test(...)` commit before `feat(...)`.

## Verification

- `npm run typecheck`, `npm run lint`, and `npm test` passed before the commits (fail 0).
- Integration (`WORKER_IT_PG_URL` set, dev Postgres on localhost:5432): tests 19, pass 16, fail 0, skipped 3. Skip reason: `abandonOpen needs an exclusive table`.
- Abandon SQL on the running dev Postgres (`mira-dev-postgres-1`, compose `--env-file .env`, no `compose down`): `BEGIN`, `UPDATE 0`, `ROLLBACK`.
- All 10 SQL blocks in the runbook ran with `ON_ERROR_STOP=1` and no error. Empty results are expected for the shadow and soak queries. Compose without `--env-file` cannot interpolate `LLM_BASE_URL` in this shell, so the plan's bare compose command was not used. The stack was not stopped.
- `rg` equivalent: one `abandonOpenCommands(` in `src/entrypoints/main.ts`, inside the orchestrator block, guarded by `abandonInline`.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

Ready for 07-02. 07-02 is not started. Phase 7 is not complete.

CUT-01 is listed on this plan, and the code half (abandon on an inline start, plus the runbook) is in place. The requirement stays open until 07-02 records the parity decision, the switch, the rollback rehearsal, and the soak. `REQUIREMENTS.md` was not checked off.

## Self-Check: PASSED

- Created files exist: `src/core/orchestrator/abandon-commands.ts`, `src/core/orchestrator/abandon-commands.test.ts`, `docs/05-operations/worker-cutover.md`.
- Commits exist: `e94013e`, `5f34f37`, `f1a084c`, `0f182b9`.
- 07-01 is ticked in `07-SPEC.md`. 07-02 is not ticked.
- `STATE.md` frontmatter keeps `workstream: worker`, `created: 2026-12-15`, `milestone_name: worker`. `current_phase: 7`, `current_plan: 1`, `completed_phases: 6`.

## Known Stubs

None. The soak SQL uses `TIMESTAMPTZ '2027-01-01 00:00:00+03'` because the plan says to replace that date with the soak start during 07-02.
