---
phase: 01-contracts
plan: "01"
subsystem: contracts
tags: [typescript, codec, worker, json]

requires: []
provides:
  - Versioned worker command and result types in src/contracts/worker
  - Strict encode/decode/validate/peek codec with ContractError
  - Shared review types re-exported from core domain and policy
affects: [01-02, worker-runtime, core-dispatch]

tech-stack:
  added: []
  patterns:
    - Hand-written wire validation that rebuilds a fresh object and drops unknown keys
    - Core re-exports moved types so existing imports stay valid

key-files:
  created:
    - src/contracts/worker/codec.ts
    - src/contracts/worker/validate.ts
    - src/contracts/worker/fixtures.ts
    - src/contracts/worker/codec.test.ts
  modified:
    - src/core/domain/index.ts
    - src/core/policy/types.ts

key-decisions:
  - "Shared review types live in src/contracts/worker and are re-exported from core."
  - "Optional wire fields are omitted when absent; they are never set to undefined."

patterns-established:
  - "Worker wire messages use schemaVersion 1, ContractError codes, and a 1 MiB limit."
  - "src/contracts/worker imports nothing from src/ outside its own folder."

requirements-completed: [CTR-01]

duration: 19min
completed: 2026-12-16
---

# Phase 1 Plan 01: Worker Wire Contract Summary

**Versioned worker codec that round-trips review, describe, and reply messages and rejects the contract error table**

## Performance

- **Duration:** 19 min
- **Started:** 2026-12-16T00:45:26Z
- **Completed:** 2026-12-16T01:04:19Z
- **Tasks:** 3 (Task 0 was a precondition gate, not a commit)
- **Files modified:** 12

## Accomplishments

- Moved shared review output and context types into `src/contracts/worker` and re-exported them from core domain and policy.
- Added command, result, and envelope types plus fixtures for later phases.
- Added a strict codec: unknown keys are dropped, optional keys are omitted, and the rejection table throws `ContractError` with the listed code and path.

## Task Commits

Each task was committed atomically:

1. **Task 1: Move shared review types into contracts** - `be0f5bd` (refactor)
2. **Task 2: Envelope, commands, results, and fixtures** - `6405b24` (feat)
3. **Task 3: Codec with strict validation** - `99e182e` (feat)

**Plan metadata:** docs commit that adds this summary

## Files Created/Modified

- `src/contracts/worker/review-output.ts` - Severity, verdict, finding, and review result
- `src/contracts/worker/context.ts` - Trigger, CI, policy, and MR snapshot types
- `src/contracts/worker/envelope.ts` - Schema version, kinds, size limits, route pattern
- `src/contracts/worker/commands.ts` - Review, describe, and reply commands
- `src/contracts/worker/results.ts` - Worker results, failures, and token usage
- `src/contracts/worker/fixtures.ts` - Valid sample commands and results for tests
- `src/contracts/worker/validate.ts` - Internal field readers used by the codec
- `src/contracts/worker/codec.ts` - encode, decode, validate, and peek
- `src/contracts/worker/codec.test.ts` - Round-trip, rejection, encode, and peek tests
- `src/contracts/worker/index.ts` - Public barrel (fixtures and validate stay internal)
- `src/core/domain/index.ts` - Re-exports the moved domain types
- `src/core/policy/types.ts` - Re-exports strictness, locale, and context budget

## Decisions Made

- Shared types live in the worker contract. Core re-exports them so no other file changes its imports.
- Decoders rebuild a fresh object. Absent optional fields are left off the object.

## Deviations from Plan

None - plan executed exactly as written.

Optional fields are omitted with `isUndefined` from es-toolkit. The plan's sketch used `=== undefined`, which this repo does not allow. The wire behavior is the same.

## TDD Gate Compliance

Task 3 is `tdd="true"`, and the plan's done line requires one `feat` commit. The tests were written first and failed because `codec.ts` exported nothing. The implementation then passed in the same commit (`99e182e`). There is no separate `test(...)` commit.

## Issues Encountered

None

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Plan 01-02 can add the layer-boundary lint rule and the reference doc against this contract.
- Codec tests: 53 new tests (suite 409 → 462). One fixture per kind round-trips. Every rejection row fails with the listed code and path.

## Self-Check: PASSED

- FOUND: src/contracts/worker/codec.ts
- FOUND: src/contracts/worker/validate.ts
- FOUND: src/contracts/worker/codec.test.ts
- FOUND: src/contracts/worker/fixtures.ts
- FOUND: be0f5bd
- FOUND: 6405b24
- FOUND: 99e182e

---
*Phase: 01-contracts*
*Completed: 2026-12-16*
