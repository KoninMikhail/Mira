---
phase: 06-core-bridge
plan: "02"
subsystem: core-bridge
tags: [postgres, command-ledger, contract, store]

requires:
  - phase: 06-01
    provides: CommandLedger port, sample review commands, and execution settings
provides:
  - InMemoryCommandLedger and FakeCommandBus for core tests
  - PostgresCommandLedger plus idempotent worker_command migration
  - One 16-row contract suite, green on memory and on dev Postgres
affects: [06-03, 06-04, 07-01]

tech-stack:
  added: []
  patterns:
    - "Adapter tests call runCommandLedgerContract; the suite file is not itself a *.test.ts."
    - "Finish and scheduleRetry update a row only from dispatched with the same attempt."
    - "Null ledger columns are omitted so exactOptionalPropertyTypes stays valid."

key-files:
  created:
    - src/adapters/store/command-ledger-contract.ts
    - src/adapters/store/memory-command-ledger.test.ts
    - src/adapters/store/postgres/command-ledger.ts
    - src/adapters/store/postgres/command-ledger.test.ts
    - test/integration/worker-ledger.test.ts
  modified:
    - src/core/ports/fakes.ts
    - src/adapters/store/postgres/schema.ts
    - src/adapters/store/postgres/index.ts
    - src/adapters/store/postgres/operator-query.test.ts

key-decisions:
  - "Memory and Postgres share one contract. A finish or retry wins only from dispatched with the same attempt."
  - "The Postgres run deletes only that run's ids before each row so an earlier retry-wait row cannot fill claimDue."
  - "abandonOpen is implemented because the port already requires it. Contract rows 17-19 stay in phase 7."

patterns-established:
  - "Command ledger reads and writes go through structuredClone in memory and through jsonb round-trip in Postgres."

requirements-completed: [BRG-02]

duration: 23min
completed: 2026-12-16
---

# Phase 6 Plan 2: Command Ledger Summary

**In-memory and Postgres command ledgers share one 16-row contract, with conditional finish and retry and an idempotent `worker_command` table**

## Performance

- **Duration:** 23 min
- **Started:** 2026-12-16T09:23:00Z
- **Completed:** 2026-12-16T09:45:45Z
- **Tasks:** 4 (Task 0 gate plus 3 commits)
- **Files modified:** 9

## Accomplishments

- `InMemoryCommandLedger` and `FakeCommandBus` live with the other port fakes. Check-and-set is synchronous, so one of two concurrent `finish` calls wins.
- `PostgresCommandLedger` uses conditional `UPDATE`s. `migratePostgres` creates `worker_command` and the due and deadline indexes.
- The same 16 contract rows pass on the memory fake (`npm test`) and on dev Postgres (separate `node --test` run).

## Task Commits

Each task was committed atomically:

1. **Task 1: Contract suite and memory ledger** - `8c36993` (feat)
2. **Task 2: Postgres schema and ledger** - `82f09ec` (feat)
3. **Task 3: Postgres contract run** - `6d8447a` (test)

Task 0 was a precondition gate and has no commit.

**Plan metadata:** `docs(planning): summarize 06-02 command ledger`

## Files Created/Modified

- `src/adapters/store/command-ledger-contract.ts` - shared 16-row behavior suite
- `src/adapters/store/memory-command-ledger.test.ts` - runs the suite on a fresh in-memory ledger
- `src/core/ports/fakes.ts` - `InMemoryCommandLedger` and `FakeCommandBus`
- `src/adapters/store/postgres/schema.ts` - `worker_command` table and two indexes
- `src/adapters/store/postgres/command-ledger.ts` - `PostgresCommandLedger`
- `src/adapters/store/postgres/command-ledger.test.ts` - fake-pool migration, mapping, finish, and insert tests
- `src/adapters/store/postgres/index.ts` - exports `PostgresCommandLedger`
- `src/adapters/store/postgres/operator-query.test.ts` - migration count includes the new table
- `test/integration/worker-ledger.test.ts` - contract on dev Postgres; skipped when the URL is unset

## Decisions Made

- Memory and Postgres share one contract. A second `finish` or `scheduleRetry` returns false once the row has left `dispatched` or the attempt differs.
- Optional record keys (`dueAt`, `lastFailure`, `shadowInline`, `shadowWorker`) are omitted when absent.
- The integration harness deletes only ids from the current run before each row. Assertions stay the full contract rows.
- `abandonOpen` is on the class because `CommandLedger` already requires it. The three abandon contract rows remain phase 7 work.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Migration test still expected three tables**
- **Found during:** Task 2 (Postgres schema and ledger)
- **Issue:** `operator-query.test.ts` asserted exactly three `CREATE TABLE` statements. Adding `worker_command` made `npm test` fail.
- **Fix:** Expect `worker_command` as the fourth table and a count of 4.
- **Files modified:** `src/adapters/store/postgres/operator-query.test.ts`
- **Verification:** `npm test` exit 0
- **Committed in:** `82f09ec` (Task 2 commit)

**2. [Rule 2 - Missing Critical] `abandonOpen` is required by the port**
- **Found during:** Task 1 (memory ledger) and Task 2 (Postgres ledger)
- **Issue:** Plan 06-01 already put `abandonOpen` on `CommandLedger`. A class that omits it does not typecheck. Phase 7 adds the contract rows, not the method.
- **Fix:** Memory sorts open rows by `createdAt` then `commandId`, marks them `failed`, and clears `dueAt`. Postgres uses the conditional `UPDATE ... FOR UPDATE SKIP LOCKED` from the port comment.
- **Files modified:** `src/core/ports/fakes.ts`, `src/adapters/store/postgres/command-ledger.ts`
- **Verification:** `npm run typecheck` exit 0. Contract rows 17–19 were not added.
- **Committed in:** `8c36993` and `82f09ec`

**3. [Rule 2 - Missing Critical] Shared-table rows must not consume `claimDue`'s limit**
- **Found during:** Task 3 (Postgres contract run)
- **Issue:** Each contract row leaves `dispatched` or `retry-wait` rows. A later `claimDue(limit)` would return those rows, so rows 9–12 could not match the table on one shared database. Filtering rows 10–12 by the run prefix does not fix a SQL `LIMIT` already filled by earlier rows.
- **Fix:** Before each row, delete only command ids from this run (`idPrefix`). Foreign rows are not deleted. The 16 assertions are unchanged.
- **Files modified:** `test/integration/worker-ledger.test.ts`
- **Verification:** Postgres contract 16 pass, 0 fail
- **Committed in:** `6d8447a` (Task 3 commit)

---

**Total deviations:** 3 auto-fixed (1 bug, 2 missing critical)
**Impact on plan:** All three keep the suite green and the port implementable. No new dependencies and no weaker assertions.

## TDD Gate Compliance

The plan is `type: tdd`, and PLAN-CONVENTIONS requires one commit per task. Each task was red (missing export) then green before that single commit. There is no separate `test(...)` commit followed by a `feat(...)` commit.

## Issues Encountered

None. Docker was already up. Dev Postgres became healthy, and the contract run passed.

## User Setup Required

None - no external service configuration required. The integration test uses the existing dev Postgres and skips when `WORKER_IT_PG_URL` is unset.

## Next Phase Readiness

- 06-03 can dispatch through `InMemoryCommandLedger` and `FakeCommandBus`.
- Production wiring still belongs to 06-05. `abandonOpen` contract rows belong to 07-01.

## Known Stubs

None.

## Threat Flags

| Flag | File | Description |
|------|------|-------------|
| threat_flag: schema | `src/adapters/store/postgres/schema.ts` | New `worker_command` table stores the command, meta, failure, and shadow jsonb. |

## Self-Check: PASSED

- FOUND: `src/adapters/store/command-ledger-contract.ts`
- FOUND: `src/adapters/store/memory-command-ledger.test.ts`
- FOUND: `src/adapters/store/postgres/command-ledger.ts`
- FOUND: `src/adapters/store/postgres/command-ledger.test.ts`
- FOUND: `test/integration/worker-ledger.test.ts`
- FOUND: `8c36993`
- FOUND: `82f09ec`
- FOUND: `6d8447a`

---
*Phase: 06-core-bridge*
*Completed: 2026-12-16*
