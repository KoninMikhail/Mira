---
phase: 05-docs
plan: "01"
subsystem: docs
tags: [harness, contract, worker-engine, policy]

requires:
  - phase: 04-cli-engine
    provides: cli engine, Claude Code example,
provides:
  - harness format reference and customize guide
  - contract v2, WORKER_ENGINE, and removed policy and env keys in the docs
affects: [05-02]

tech-stack:
  added: []
  patterns:
    - "Docs quote startup and load errors from src; the code wins when the plan text differs"
    - "Removed settings stay only in Removed tables and the v1 upgrade section"

key-files:
  created:
    - docs/03-reference/harness.md
    - docs/02-guides/customize-harness.md
  modified:
    - docs/03-reference/worker-contract.md
    - docs/03-reference/environment.md
    - docs/03-reference/policy-config.md
    - docs/02-guides/configure-project-policy.md
    - The decision record was removed when the ADR log was cleared on 2026-12-19.

key-decisions:
  - "Policy load errors are two strings, one for context_budget and one for contextBudget"
  - "Core ignores MIRA_PROFILES_DIR; the worker refuses it"
  - "DOC-02 stays open until 05-02 covers deployment, security, and the memory bank"

patterns-established:
  - "Harness format lives in docs/03-reference/harness.md; the how-to lives in docs/02-guides/customize-harness.md"

requirements-completed: []

duration: 4h 8m
completed: 2026-12-18
---

# Phase 5 Plan 01: Harness reference and guides Summary

**The harness reference and customize guide, with contract v2, `WORKER_ENGINE`, and the removed policy and env keys written to match the code.**

## Performance

- **Duration:** 4h 8m wall clock across two sessions (Tasks 1–2 at 16:09Z; Task 3 continued and committed at 20:16Z)
- **Started:** 2026-12-18T16:09:12Z
- **Completed:** 2026-12-18T20:17:27Z
- **Tasks:** 3 (Task 0 was a precondition gate, no commit)
- **Files modified:** 15 (2 created, 1 deleted, 12 edited)

## Accomplishments

- `docs/03-reference/harness.md` documents the harness layout, `harness.yml`, pack files, placeholders, `pack.yml`, inheritance, revision, engine params, the built-in packs, and startup errors. `review-profiles.md` is deleted.
- `docs/02-guides/customize-harness.md` walks through a mount, a per-model pack, request params, a CLI worker, and the schema v1 upgrade.
- `worker-contract.md` is schema v2: no `profile` or `contextBudget`, `harnessRevision` instead of `promptRevision`, no dual-version window, and a "Write your own worker" section.

## Task Commits

Each task was committed atomically:

1. **Task 1: Harness reference** - `bca8e73` (docs)
2. **Task 2: Harness guide** - `8758da7` (docs)
3. **Task 3: Contract, environment, policy, and leftovers** - `84321c3` (docs)

**Plan metadata:** docs commit that adds this summary

## Files Created/Modified

- `docs/03-reference/harness.md` - harness format reference
- `docs/02-guides/customize-harness.md` - mount, per-model pack, params, CLI worker, v1 upgrade
- `docs/03-reference/review-profiles.md` - deleted
- `docs/03-reference/README.md` - harness row and sources
- `docs/README.md` - section 03 says harness
- `docs/02-guides/README.md` - customize-harness row
- `docs/03-reference/worker-contract.md` - schema v2, `harnessRevision`, write-your-own-worker
- `docs/03-reference/environment.md` - `WORKER_ENGINE`, `MIRA_HARNESS_DIR`, removed env table, `REVIEW_KEY_VERSION`
- `docs/03-reference/policy-config.md` - `profile` and `context_budget` removed; load-error table
- `docs/02-guides/configure-project-policy.md` - same removal and load-error table
- `docs/02-guides/local-development.md` - dev compose mounts `harness/`, not `prompts/` or `profiles/`
- `docs/03-reference/finding-schema.md` - review prompt is the pack file `prompts/review.md`
- The decision record was removed when the ADR log was cleared on 2026-12-19.

`docs/02-guides/performance-scaling.md` and `docs/01-concepts/roadmap.md` had no leftover matches. They were not edited.

## Decisions Made

- Removed-key tables quote `src/config/policy-config.ts`. `context_budget` and `contextBudget` are separate errors.
- `MIRA_PROFILES_DIR` is ignored by core (`src` has no reader outside the worker config) and refused by the worker with the removal `WorkerConfigError`.
- `REVIEW_KEY_VERSION` in `src/entrypoints/main.ts` is `review.v5`. `foldCiIntoPromptVersion` appends `+ci.<kind>` except for a missing kind and `wait`.
- DOC-02 is not checked off. Its text also requires deployment, security, and the memory bank, which 05-02 still edits.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Quoted the two policy load errors separately**
- **Found during:** Task 3 (Contract, environment, policy, and leftovers)
- **Issue:** The plan's table combined `context_budget` / `contextBudget` into one row whose error text only named `context_budget`. The parser prefixes whichever key is present.
- **Fix:** Two rows, each with the path the code builds (`<path>.context_budget: …` and `<path>.contextBudget: …`).
- **Files modified:** `docs/03-reference/policy-config.md`, `docs/02-guides/configure-project-policy.md`
- **Verification:** texts match `fail()` in `src/config/policy-config.ts`
- **Committed in:** `84321c3` (Task 3 commit)

**2. [Rule 1 - Bug] Replaced the deleted profile-fingerprint paragraph**
- **Found during:** Task 3
- **Issue:** `environment.md` still described `PROMPT_VERSION` `review.v4` plus a profile hash and linked `review-profiles.md`.
- **Fix:** Documented `REVIEW_KEY_VERSION` `review.v5` and the CI suffix from `foldCiIntoPromptVersion`.
- **Files modified:** `docs/03-reference/environment.md`
- **Verification:** `src/entrypoints/main.ts` and `src/core/ci/classify.ts`
- **Committed in:** `84321c3`

**3. [Rule 3 - Blocking] Retargeted the link off the deleted file**
- **Found during:** Task 3
- **Issue:** The plan only named the status line. The context link still pointed at `review-profiles.md`.
- **Fix:** Status is Superseded. The context link points at `harness.md`. The decision record was removed when the ADR log was cleared on 2026-12-19.
- **Files modified:** `
- **Verification:** `rg review-profiles docs` has no doc link (planning files still name the old path)
- **Committed in:** `84321c3`

**4. [Rule 1 - Bug] Matched the dev compose description to the Dockerfiles**
- **Found during:** Task 3
- **Issue:** The in-progress edit said Node 24 and treated `node dist/entrypoints/main.js` as the image entrypoint.
- **Fix:** Node 26 (`deploy/Dockerfile.dev`). Core starts through `deploy/entrypoint.sh`, which execs `node dist/entrypoints/main.js`.
- **Files modified:** `docs/02-guides/local-development.md`
- **Verification:** `deploy/Dockerfile.dev`, `deploy/Dockerfile`, `deploy/entrypoint.sh`, `deploy/docker-compose.dev.yml`
- **Committed in:** `84321c3`

---

**Total deviations:** 4 auto-fixed (3 bug, 1 blocking)
**Impact on plan:** All four keep the docs equal to the code. No new behavior.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

Ready for 05-02. Architecture, operations, prod compose, and the memory bank still describe prompts, profiles, and `promptRevision`. Those files are 05-02's inventory. bodies stay as history.

## Verification notes

- `npm run typecheck` exited 0.
- `npm run lint` exited 0. Existing `oxlint` warnings were not introduced by this plan.
- `npm test` exited 0: 1105 tests, 1104 pass, 1 skipped, 0 fail.
- Format: not needed (Markdown only). Graphify: not run (`graphify-out/graph.json` is absent; no code edits).
- Integration tests were not run. This plan did not change the RabbitMQ transport, the command ledger, or `src/worker/runtime`.
- `.planning/workstreams/core/config.json` is still untracked and was not staged.

## Self-Check: PASSED

- Task commits on `main`: `bca8e73`, `8758da7`, `84321c3`.
- `docs/03-reference/harness.md` and `docs/02-guides/customize-harness.md` exist.
- `docs/03-reference/review-profiles.md` is missing.
- 05-SPEC ticks 05-01. Phase 5 on the roadmap stays open. `completed_plans` is 11. Next plan is 05-02.
