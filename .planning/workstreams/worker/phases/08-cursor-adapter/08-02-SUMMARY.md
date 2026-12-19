---
phase: 08-cursor-adapter
plan: "02"
subsystem: llm-adapter
tags: [cursor, sdk, llm, contract-suite, cancellation]

requires:
  - phase: 08-cursor-adapter
    provides: createCheckoutFs, a read-only FileSystem over the checkout
provides:
  - createCursorRunner on @cursor/sdk 1.6.0, one local agent per LlmTask
  - toCursorLlmError and runErrorToLlmError for the phase 8 error tables
  - A cursor contract suite driven by an injected fake agent factory
affects: [08-03]

tech-stack:
  added: []
  patterns:
    - "Import @cursor/sdk from the package root only, so instanceof stays on one copy."
    - "local.cwd is a throwaway run directory. The checkout is mounted through local.fs."
    - "The contract suite injects CursorAgentFactory and never calls Agent.create."

key-files:
  created:
    - src/adapters/llm/cursor/errors.ts
    - src/adapters/llm/cursor/errors.test.ts
    - src/adapters/llm/cursor/cursor-fake.ts
    - src/adapters/llm/cursor/cursor-runner.ts
    - src/adapters/llm/cursor/cursor-runner.test.ts
    - src/adapters/llm/cursor/index.ts
  modified: []

key-decisions:
  - "Task 1 and Task 2 are separate commits. The execute instruction said to commit each task, and the files do not overlap."
  - "An unset LlmError status key is deleted. The class field otherwise stays present with value undefined."
  - "requirements-completed is empty. LLM-02 still needs 08-03 provider wiring. LLM-05 covers every adapter, and anthropic and opencode are later phases."

patterns-established:
  - "Stop wiring is installed before the state root is prepared, and a late agent is closed without sending."
  - "outputSchema is sent only when the JSON schema root type is object."
  - "Usage omits zero cache counts and a missing reasoningTokens field, and omits the usage key when the SDK reports none."

requirements-completed: []

duration: 22min
completed: 2026-12-16
---

# Phase 8 Plan 02: Cursor Runner Summary

**`createCursorRunner` on `@cursor/sdk` 1.6.0: one local agent per task, a read-only checkout, deadline cancel, and a fake contract suite**

## Performance

- **Duration:** 22 min
- **Started:** 2026-12-16T11:27:00Z
- **Completed:** 2026-12-16T11:49:12Z
- **Tasks:** 3 (Task 0 was a precondition gate and produced no commit)
- **Files modified:** 6

## Accomplishments

- `toCursorLlmError` and `runErrorToLlmError` follow both phase 8 tables, redact the run key, and cap detail at 4000 characters.
- `createCursorRunner` creates one agent per `LlmTask` with an explicit api key, read tools or none, `enableAgentRetries: false`, `settingSources: []`, and the checkout from `createCheckoutFs`.
- Abort and the deadline timer cancel the run. Per-run state is removed, and the state root is wiped once before the first run.
- `runLlmContractSuite('cursor', driver)` is green with an injected fake. `npm test` is 998 passing, including 9 `cursor contract:` cases.

## Task Commits

Each task was committed atomically:

1. **Task 1: Error mapping** - `4439518` (feat)
2. **Task 2: Fake SDK, createCursorRunner, contract suite** - `e59d9cc` (feat)

**Plan metadata:** pending docs commit for this summary.

## Files Created/Modified

- `src/adapters/llm/cursor/errors.ts` - SDK and run-error mapping onto `LlmError`
- `src/adapters/llm/cursor/errors.test.ts` - both error tables, redaction, and the 4000-character cap
- `src/adapters/llm/cursor/cursor-fake.ts` - scripted agent factory with no network
- `src/adapters/llm/cursor/cursor-runner.ts` - `createCursorRunner`
- `src/adapters/llm/cursor/cursor-runner.test.ts` - contract suite plus the 23 runner cases
- `src/adapters/llm/cursor/index.ts` - public exports, not the fake

## Decisions Made

- Task 1 and Task 2 landed in separate commits (`4439518`, `e59d9cc`). The plan's Task 1 `<done>` line said "Commit with Task 2"; the execute instruction for this run said to commit each task, and the file lists do not overlap.
- `LlmError.status` is a class field, so Node defines the key even when the constructor skips it. The mapper deletes that key when the table says status is absent.
- The tools array is built from a string-literal tuple so it assigns to `ToolName[]`. `CURSOR_READ_TOOLS` re-exports that tuple as `readonly string[]`.
- `requirements-completed` stays empty. This plan does not wire `providers.ts` (08-03) and does not finish LLM-05 for the other adapters.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Drop the unset status key on LlmError**

- **Found during:** Task 1 (Error mapping)
- **Issue:** `new LlmError(...)` without a status still has `'status' in error === true`, because `status` is a class field initialized to undefined. The plan's tests require the key to be absent when the table has no status.
- **Fix:** `Reflect.deleteProperty(error, 'status')` when status was not a number. `LlmError` itself was not edited.
- **Files modified:** `src/adapters/llm/cursor/errors.ts`
- **Verification:** `errors.test.ts` asserts `'status' in mapped === false` for every row without a status. 21 error tests pass.
- **Committed in:** `4439518`

---

**Total deviations:** 1 auto-fixed (1 bug)
**Impact on plan:** The delete matches the specified status absence. No new dependency and no change outside `files_modified`.

## TDD Gate Compliance

Task 1 tests were run before `errors.ts` existed and failed with `ERR_MODULE_NOT_FOUND`. Implementation then made those tests pass. Task 2's runner was written in the same pass as its tests, so the first runner run was already green after a missing import was added. The plan's `<done>` lines do not ask for a separate `test(08-02)` commit. There is a `feat(llm)` commit for each task.

## Issues Encountered

None

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Ready for 08-03 (provider wiring). This execution did not start it.
- `STATE.md` was not edited. Phase 6 plan 06-05 is still open on the dev-stack check, so phase 6 stays incomplete.
- `ROADMAP.md` and `.env` were not edited.

## Self-Check: PASSED

- Files listed under key-files exist on disk.
- Commits `4439518` and `e59d9cc` are in `git log`.

---

*Phase: 08-cursor-adapter*
*Completed: 2026-12-16*
