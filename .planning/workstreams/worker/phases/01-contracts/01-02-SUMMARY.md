---
phase: 01-contracts
plan: "02"
subsystem: contracts
tags: [oxlint, layer-boundaries, worker, documentation]

requires:
  - phase: 01-contracts
    provides: Worker command and result types plus the codec in src/contracts/worker
provides:
  - oxlint rule mira/layer-boundaries enabled as error
  - Reference doc for the worker wire contract
affects: [worker-runtime, worker-adapters, core-bridge]

tech-stack:
  added: []
  patterns:
    - Layer of a file is the path segment after the last /src/
    - src/contracts may import only node: built-ins

key-files:
  created:
    - scripts/lint/layer-boundaries.test.mjs
    - docs/03-reference/worker-contract.md
  modified:
    - scripts/lint/oxlint-plugin.mjs
    - .oxlintrc.json
    - docs/03-reference/README.md

key-decisions:
  - "oxlint 1.98 exposes the absolute path on context.filename."
  - "src/contracts may import only node: built-ins; package imports fail mira/layer-boundaries."

patterns-established:
  - "Forbidden layer imports are an oxlint error, not a review comment."

requirements-completed: [CTR-01, CTR-02]

duration: 14min
completed: 2026-12-16
---

# Phase 1 Plan 02: Layer Boundaries Summary

**Oxlint rule mira/layer-boundaries rejects forbidden layer imports, and the wire contract is documented field by field**

## Performance

- **Duration:** 14 min
- **Started:** 2026-12-16T01:07:18Z
- **Completed:** 2026-12-16T01:21:06Z
- **Tasks:** 4 (Task 0 was a gate; Task 1 was a probe and was not committed)
- **Files modified:** 5

## Accomplishments

- Added `mira/layer-boundaries` and enabled it as `error`. The fixture test expects the 14 forbidden imports and ignores every other diagnostic.
- Confirmed a real `core` → `worker` import fails `npm run lint` with that code, then removed the probe line.
- Documented every command and result field, the 1 MiB limit, the `schemaVersion` rule, and the `ContractError` order.

## Task Commits

Each committing task was committed atomically:

1. **Task 0: Preconditions** - no commit (gate)
2. **Task 1: Probe the filename API** - no commit (plugin restored)
3. **Task 2: Rule mira/layer-boundaries** - `d80ca2e` (feat)
4. **Task 3: Reference doc** - `81a3802` (docs)

**Plan metadata:** docs commit that adds this summary

## Files Created/Modified

- `scripts/lint/oxlint-plugin.mjs` - `layerOf` and the `layer-boundaries` rule
- `scripts/lint/layer-boundaries.test.mjs` - 14 forbidden imports, allowed imports stay silent
- `.oxlintrc.json` - `mira/layer-boundaries` set to `error`
- `docs/03-reference/worker-contract.md` - Wire fields, limits, versioning, errors, fixture JSON
- `docs/03-reference/README.md` - Link to `./worker-contract.md`

## Decisions Made

- Use `context.filename`. In oxlint 1.98 it is the absolute path; `physicalFilename` matched it.
- `src/contracts` may import only `node:` built-ins. `es-toolkit` stays out of that folder (commit `d8cec2f`, not part of this plan's diff).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Satisfied oxlint curly and no-nested-ternary in the new rule**
- **Found during:** Task 2 (Rule mira/layer-boundaries)
- **Issue:** The plan's nested ternary and braced single-statement `if` fail `no-nested-ternary` and `curly` (`multi`).
- **Fix:** `layerOf` uses `if` statements. Single-statement `if`s have no braces.
- **Files modified:** `scripts/lint/oxlint-plugin.mjs`
- **Verification:** `npm run lint` exits 0 with the rule enabled
- **Committed in:** `d80ca2e`

**2. [Acceptance path] Probe file was `src/core/unavailable-review.ts`**
- **Found during:** Task 2
- **Issue:** `src/core/index.ts` does not exist. The plan allows any core file.
- **Fix:** Prepended `import type { x } from '../worker/nothing.ts'`, saw exit code 1 and `mira(layer-boundaries)`, then `git checkout --` that file.
- **Files modified:** none in the commit
- **Verification:** `git diff` for that file was empty before the Task 2 commit
- **Committed in:** not committed

---

**Total deviations:** 2 (1 blocking lint fix, 1 acceptance-path substitution)
**Impact on plan:** The rule matches the plan's forbidden table. No extra files were committed.

## Issues Encountered

The first repo lint with the new rule failed on `src/contracts/worker/codec.ts:1` and `validate.ts:1` (`import { isUndefined } from 'es-toolkit'`). Those files are outside this plan, so execution stopped and did not edit them. Commit `d8cec2f` removed the package imports. The resume then committed the rule. `npm run lint` is green apart from existing `mira(hoist-if-calls)` warnings.

## User Setup Required

None - no external service configuration required.

## TDD Gate Compliance

Plan `type: tdd` expects a `test(...)` commit and a later `feat(...)` commit. Task 2's `<done>` line and the resume instruction required one `feat(lint)` commit after the new test had failed (no diagnostics) and then passed. RED and GREEN are both in `d80ca2e`.

## Next Phase Readiness

Phase 1 plans are complete. Later phases can rely on `mira/layer-boundaries` and on `docs/03-reference/worker-contract.md`. No blocker remains for this plan.

## Known Stubs

None.

## Self-Check: PASSED

- FOUND: `scripts/lint/layer-boundaries.test.mjs`
- FOUND: `docs/03-reference/worker-contract.md`
- FOUND: `d80ca2e`
- FOUND: `81a3802`

---
*Phase: 01-contracts*
*Completed: 2026-12-16*
