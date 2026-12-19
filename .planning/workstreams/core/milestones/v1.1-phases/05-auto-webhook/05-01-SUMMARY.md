---
phase: 05-auto-webhook
plan: "01"
subsystem: onboarding
tags: [webhook, gitlab, membership, reconcile, core]

requires:
  - phase: 04-images-docs
    provides: core image and the hexagon boundary (core does not import adapters)
provides:
  - ProjectHookAdmin port and Guest/Maintainer access constants
  - Pure decideHookActions for create, update, and delete
  - MembershipCache that fails open until the first successful listing
  - reconcileOnce and runHookReconciler, with no GitLab code
affects: [05-02, 05-03]

tech-stack:
  added: []
  patterns:
    - "Onboarding decisions stay pure in src/core/onboarding; GitLab implements ProjectHookAdmin later"
    - "The reconcile loop copies the command sweeper's abortable sleep"

key-files:
  created:
    - src/core/onboarding/decide-hook.ts
    - src/core/onboarding/membership.ts
    - src/core/onboarding/reconcile.ts
    - src/core/onboarding/run-reconcile.ts
    - src/core/onboarding/index.ts
  modified:
    - src/core/ports/index.ts

key-decisions:
  - "Synced ids that left the Maintainer set are deleted during Set iteration; a spread copy is rejected by oxlint and deleting the current id does not skip the next"
  - "HOOK-02 through HOOK-08 stay unmarked in REQUIREMENTS.md; 05-04 marks them when the phase is done"

patterns-established:
  - "Pattern: one Mira hook is the lowest id whose url matches exactly; duplicates are deleted after that keeper is updated when needed"

requirements-completed: [HOOK-02, HOOK-03, HOOK-04, HOOK-05, HOOK-07, HOOK-08]

duration: 12min
completed: 2026-12-18
---

# Phase 5 Plan 01: Hook Reconcile Core Summary

**Pure onboarding core: a ProjectHookAdmin port, decideHookActions, a membership cache, one reconcile pass, and a loop that stops on abort.**

## Performance

- **Duration:** 12 min
- **Started:** 2026-12-18T11:03:29Z
- **Completed:** 2026-12-18T11:15:00Z
- **Tasks:** 4 (Task 0 preconditions, Tasks 1–3 committed)
- **Files modified:** 10 source files (1 edited, 9 created)

## Accomplishments

- `ProjectHookAdmin`, `ProjectRef`, `ProjectHook`, `HookSpec`, `GUEST_ACCESS` (10), and `MAINTAINER_ACCESS` (40) are on the core ports.
- `decideHookActions` creates a hook when none has Mira's exact URL, updates the lowest id when the token is unsynced or settings drift, and deletes every other Mira hook.
- `reconcileOnce` refreshes membership from the Guest listing, drops synced ids that left the Maintainer set, isolates a project failure, and logs `hooks.reconcile`. A failed listing logs `hooks.reconcile.list_failed` and leaves membership and synced unchanged.
- `runHookReconciler` runs a pass immediately and then on the interval until abort. `src/core/onboarding` does not import `src/adapters`.

## Task Commits

Each task was committed atomically:

1. **Task 1: Port and the pure hook decision** - `473a20a` (feat)
2. **Task 2: Membership cache and one reconcile pass** - `3ad1704` (feat)
3. **Task 3: The reconcile loop and the barrel** - `5bc10ba` (feat)

**Plan metadata:** this commit (`docs(planning): summarize core 05-01 hook reconcile`)

## Files Created/Modified

- `src/core/ports/index.ts` - appends the onboarding port and access-level constants
- `src/core/onboarding/decide-hook.ts` - pure create/update/delete decision
- `src/core/onboarding/decide-hook.test.ts` - URL match, settings drift, duplicates, no input mutation
- `src/core/onboarding/membership.ts` - id and path cache; unknown until the first replace
- `src/core/onboarding/membership.test.ts` - unknown, indexed, then a known empty set
- `src/core/onboarding/reconcile.ts` - one pass with per-project isolation
- `src/core/onboarding/reconcile.test.ts` - counts, list failure, guest membership, synced reset, call order
- `src/core/onboarding/run-reconcile.ts` - interval loop until abort
- `src/core/onboarding/run-reconcile.test.ts` - abort during listing, already aborted, non-Error listing failure
- `src/core/onboarding/index.ts` - barrel for the four modules

## Decisions Made

- Synced-set cleanup iterates the `Set` and deletes the current id. oxlint `no-useless-spread` rejects `[...set]` in `for...of`. Deleting the current element does not skip the next id (checked with a small script).
- Switch cases have braces (`unicorn/switch-case-braces`). A `for` whose body is one statement has no extra braces (`curly: multi`), the same shape as `command-sweeper.ts`.
- REQUIREMENTS.md rows for HOOK-02 … HOOK-08 are not marked complete. They are not Pending checkboxes, and 05-04 marks HOOK-01 … HOOK-08 when the adapter, ingress, and docs exist. This plan's `requirements-completed` list is the plan frontmatter, not a claim that GitLab wiring is live.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] oxlint curly and switch-case-braces**
- **Found during:** Task 2 (membership cache and one reconcile pass)
- **Issue:** The plan's `for` bodies were braced, and `switch` cases were not. oxlint errors on both.
- **Fix:** Single-statement `for` bodies are unbraced. Each `case` has braces.
- **Files modified:** `src/core/onboarding/reconcile.ts`
- **Verification:** `npm run lint` exited 0. Reconcile tests passed.
- **Committed in:** `3ad1704` (Task 2 commit)

**2. [Rule 3 - Blocking] no-useless-spread on the synced-set copy**
- **Found during:** Task 2 (membership cache and one reconcile pass)
- **Issue:** The plan copied the set with `[...deps.state.synced]` before deleting. oxlint rejects that spread in `for...of`.
- **Fix:** Iterate `deps.state.synced` and delete the current id. A script confirmed that deleting the current element leaves the following ids in place.
- **Files modified:** `src/core/onboarding/reconcile.ts`
- **Verification:** `synced ids that left the maintainer set are dropped` passed.
- **Committed in:** `3ad1704` (Task 2 commit)

**3. [Rule 3 - Blocking] index-signature field access in tests**
- **Found during:** Task 2 (membership cache and one reconcile pass)
- **Issue:** `fields.error` fails `TS4111` under `noPropertyAccessFromIndexSignature`.
- **Fix:** Read the log field as `fields['error']`.
- **Files modified:** `src/core/onboarding/reconcile.test.ts`
- **Verification:** `npm run typecheck` exited 0.
- **Committed in:** `3ad1704` (Task 2 commit)

**4. [Rule 2 - Missing Critical] loop tests time out in 2 seconds**
- **Found during:** Task 3 (the reconcile loop and the barrel)
- **Issue:** The plan uses `intervalMs: 60_000`. A missed abort would hang the suite for a minute.
- **Fix:** The two abort tests pass `{ timeout: 2_000 }` to `node:test`.
- **Files modified:** `src/core/onboarding/run-reconcile.test.ts`
- **Verification:** Both tests passed in a few milliseconds.
- **Committed in:** `5bc10ba` (Task 3 commit)

---

**Total deviations:** 4 auto-fixed (3 blocking, 1 missing critical)
**Impact on plan:** Lint and typecheck rules, plus a test timeout. Behavior matches the spec.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Test counts

| Point | Tests | Pass | Fail | Skipped |
| --- | ---: | ---: | ---: | ---: |
| Task 0 baseline | 979 | 978 | 0 | 1 |
| After Task 2 | 1001 | 1000 | 0 | 1 |
| After Task 3 | 1004 | 1003 | 0 | 1 |

Task 1 ran `npm run typecheck`, `npm run lint`, and the 12 new tests (12 pass) before its commit. The next full `npm test` (after Task 2) included those tests. `rg "adapters/" src/core/onboarding` has no match. Production log names are `hooks.reconcile`, `hooks.reconcile.list_failed`, `hooks.reconcile.project_failed`, and `hooks.reconcile.failed`.

## Next Phase Readiness

Ready for 05-02 (`GitLabClient.delete` and `GitLabHookAdmin`). This plan does not wire the loop or filter orphan events. Those are 05-02 and 05-03.

## Self-Check: PASSED

- FOUND: `.planning/workstreams/core/milestones/v1.1-phases/05-auto-webhook/05-01-SUMMARY.md`
- FOUND: `473a20a` `feat(core): add the project hook port and the pure hook decision`
- FOUND: `3ad1704` `feat(core): reconcile Mira project hooks against bot membership`
- FOUND: `5bc10ba` `feat(core): run the hook reconcile loop until shutdown`
- FOUND: `src/core/onboarding/decide-hook.ts`, `membership.ts`, `reconcile.ts`, `run-reconcile.ts`, `index.ts`

---

*Phase: 05-auto-webhook*
*Completed: 2026-12-18*
