---
phase: 10-opencode-adapter
plan: "02"
subsystem: llm-adapter
tags: [opencode, worker-provider, env-scrub]

requires:
  - phase: 10-opencode-adapter
    provides: createOpenCodeRunner from plan 10-01
  - phase: 03-llm-workspace
    provides: scrubProcessEnv before runWorkerLoop
provides:
  - createLlmRunner returns the opencode runner for provider opencode
  - Worker-layer capability rows for sessions.generate and the startup env scrub
affects: []

tech-stack:
  added: []
  patterns:
    - "The opencode case returns createOpenCodeRunner. The switch default still calls unavailable() for exhaustiveness."
    - "createLlmRunner does not call run(), so the host and scratch directory stay lazy."

key-files:
  created: []
  modified:
    - src/entrypoints/worker/providers.ts
    - src/entrypoints/worker/providers.test.ts
    - docs/04-architecture/worker-layer.md

key-decisions:
  - "LLM-04 stays open. Tasks 3 and 4 were not run."
  - "The not-available test listed only opencode, so removing opencode removed that test."

patterns-established:
  - "Provider wiring reads the key through secretFromEnv and passes it to createOpenCodeRunner. The adapter still does not write process.env."

requirements-completed: []

duration: 8min
completed: 2026-12-16
---

# Phase 10 Plan 02: OpenCode Provider Wiring Summary

**`WORKER_PROVIDER=opencode` returns `createOpenCodeRunner` without starting a host; the architecture table matches `sessions.generate` and the startup env scrub.**

## Performance

- **Duration:** 8 min
- **Started:** 2026-12-16T15:02:00Z
- **Completed:** 2026-12-16T15:09:45Z
- **Tasks:** 3 of 5 (preconditions, provider wiring, architecture table)
- **Files modified:** 3

## Accomplishments

- `createLlmRunner` returns the opencode runner when `provider` is `opencode` and `opencodeProvider` is set.
- Missing `opencodeProvider` throws `WORKER_OPENCODE_PROVIDER is required for provider opencode` before any host start.
- A missing `WORKER_LLM_API_KEY_FILE` does not throw at creation and does not create a `mira-opencode-*` directory.
- §8 of `docs/04-architecture/worker-layer.md` now describes the opencode column the plan specifies. Cursor cells are unchanged.

## Task Commits

Each code task was committed atomically:

1. **Task 1: Wire provider opencode** - `a985030` (feat)
2. **Task 2: Architecture table and rules** - `d3c3612` (docs)

Task 0 was the precondition check. It matched and has no commit.

**Plan metadata:** this summary commit (docs)

_Note: TDD tasks may have multiple commits (test → feat → refactor)_

## Files Created/Modified

- `src/entrypoints/worker/providers.ts` - opencode case calls `createOpenCodeRunner`
- `src/entrypoints/worker/providers.test.ts` - runner identity, lazy creation, missing upstream provider
- `docs/04-architecture/worker-layer.md` - opencode capability cells and the child-env scrub rule

## Decisions Made

- `requirements-completed` is empty. LLM-04 acceptance still includes the credentialed dry run.
- Anthropic and cursor stay on `createAnthropicRunner` and `createCursorRunner`.
- The switch `default` still calls `unavailable()` so the union stays exhaustive. No `WorkerProvider` case throws "is not available yet".

## Human checkpoints

Tasks 3 and 4 were not run. No OD-5 provider id, model id, integration id, or egress result is recorded. No dry-run text, usage, deadline, or wrong-key output is recorded.

dry run skipped by user

An opencode route was not enabled.

## Deviations from Plan

### Auto-fixed Issues

**1. [Plan text stale] The not-available test only listed opencode**

- **Found during:** Task 1
- **Issue:** The plan says to keep anthropic and cursor in the "not available yet" test if they still throw. They are already wired. The test array was `['opencode']` only.
- **Fix:** Removed that test and its helper. An empty loop would assert nothing, and the helper would be unused. New tests cover the opencode runner, lazy creation, and the missing `opencodeProvider` error.
- **Files modified:** `src/entrypoints/worker/providers.test.ts`
- **Verification:** `rg` finds no `provider "opencode" is not available yet` under `src`. Anthropic and cursor tests still expect those runners.
- **Commit:** `a985030`

**2. [Out of scope by instruction] Tasks 3 and 4 were not executed**

- **Found during:** Task 3
- **Issue:** The plan's human checkpoints ask for OD-5 on the deployment target and a credentialed dry run.
- **Fix:** None. Those tasks were skipped. No script was written and no key was used.
- **Files modified:** none
- **Verification:** this summary records no OD-5 or dry-run outputs
- **Commit:** none

**Total deviations:** 1 test-list adjustment, 1 skipped human segment. **Impact:** provider wiring and the architecture table match the code tasks. LLM-04 stays open.

## TDD Gate Compliance

Task 1 was red first. `node --test src/entrypoints/worker/providers.test.ts` failed the three new cases with `provider "opencode" is not available yet` (8 passed). After the opencode case, the same file passed 11/11. The plan's `<done>` line names one `feat(worker)` commit, so there is no separate `test(10-02)` commit.

## Authentication Gates

None

## Issues Encountered

None

## User Setup Required

None for the code tasks. OD-5 and the credentialed dry run still need a deployment target and a key, and they were not run in this execution.

## Next Phase Readiness

- Code tasks 0–2 are done. Phase 10's human exit is not done.
- `npm run typecheck`, `npm run lint`, and `npm test` exited 0 before the wiring commit (1147 passed, 1 skipped, 0 failed). `npm run lint` exited 0 before the docs commit.
- No production match of `provider "opencode" is not available yet`.

### Plan boundary

`STATE.md` and `ROADMAP.md` were not edited. `current_phase` stays 7. Phase 10's human exit was not marked done. `10-SPEC.md` still leaves 10-02 unchecked.

## Known Stubs

None

## Threat Flags

None. The new case uses the existing `secretFromEnv` path and does not add an endpoint. The host still starts only on `run()`.

## Self-Check: PASSED

- `src/entrypoints/worker/providers.ts` and `src/entrypoints/worker/providers.test.ts` exist and are in `a985030`.
- `docs/04-architecture/worker-layer.md` is in `d3c3612`.
- Commits `a985030` and `d3c3612` are in `git log`.
- This summary file is on disk next to `10-02-PLAN.md`.

---

*Phase: 10-opencode-adapter*
*Completed: 2026-12-16*
