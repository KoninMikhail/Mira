---
phase: 08-cursor-adapter
plan: "03"
subsystem: llm-adapter
tags: [cursor, worker, provider-factory, cursor-sdk]

requires:
  - phase: 08-cursor-adapter
    provides: createCursorRunner from plan 08-02
  - phase: 03-llm-workspace
    provides: startup env snapshot and scrubProcessEnv from plan 03-05
provides:
  - createLlmRunner returns the cursor runner for WORKER_PROVIDER=cursor
  - The architecture SDK table cursor column matches the read-only checkout and the explicit apiKey
affects: [10-opencode-adapter]

tech-stack:
  added: []
  patterns:
    - "Cursor wiring stays in the worker entrypoint factory. core does not import the SDK."
    - "The api key is secretFromEnv(config.llmKeyEnv, env) and is read on the first run."
    - "SDK state lives at path.join(config.workspaceRoot, 'cursor-state') and is not created at runner construction."

key-files:
  created: []
  modified:
    - src/entrypoints/worker/providers.ts
    - src/entrypoints/worker/providers.test.ts
    - src/config/worker.test.ts
    - docs/04-architecture/worker-layer.md

key-decisions:
  - "Anthropic stays on createAnthropicRunner. Only opencode still throws provider is not available yet."
  - "LLM-02, LLM-05, and RUN-03 stay open. Wiring and the SDK table are already in git. The deployment-target check and the credentialed dry run were skipped."

patterns-established:
  - "WORKER_PROVIDER=cursor builds createCursorRunner with the startup env snapshot and a state dir under the workspace root."

requirements-completed: []

duration: 5min
completed: 2026-12-16
---

# Phase 8 Plan 03: Cursor Provider Close-out Summary

**The worker factory already returns the Cursor runner, and the SDK table already describes the read-only checkout. The deployment check and the credentialed dry run were not run.**

## Performance

- **Duration:** 5 min
- **Started:** 2026-12-16T14:45:00Z
- **Completed:** 2026-12-16T14:50:00Z
- **Tasks:** 2 code tasks already in git. Tasks 3 and 4 (human) skipped.
- **Files modified:** 0 in this close-out. The earlier wiring and docs commits touched 4 files.

## Accomplishments

- `createLlmRunner` returns `createCursorRunner` for `provider: 'cursor'`.
- The key is `secretFromEnv(config.llmKeyEnv, env)`. `stateRoot` is `path.join(config.workspaceRoot, 'cursor-state')`. Construction does not create that directory.
- `docs/04-architecture/worker-layer.md` §8, `@cursor/sdk` 1.6 column, already has the five cells from this plan: object-schema `outputSchema`, read-only `local.fs`, read tools only, explicit `apiKey`, and the startup env scrub.
- `scrubProcessEnv(process.env)` in `src/entrypoints/worker/main.ts` still runs after config and runner construction and before `runWorkerLoop`.

## Task Commits

Each code task was already committed. This close-out did not add a second wiring commit or an empty docs commit.

1. **Task 1: Cursor provider wiring** - `0778338` (feat)
2. **Task 2: Architecture table** - `8e8def4` (docs)

Task 3 (deployment target, OD-5) and Task 4 (credentialed dry run) were skipped by the user.

**Plan metadata:** this summary commit (docs)

_Note: TDD tasks may have multiple commits (test → feat → refactor)_

## Files Created/Modified

- `src/entrypoints/worker/providers.ts` - cursor case calls `createCursorRunner` (`0778338`). Anthropic stays on `createAnthropicRunner` (`8854909`). OpenCode still calls `unavailable()`.
- `src/entrypoints/worker/providers.test.ts` - cursor name and capabilities, lazy missing key file, opencode still throws
- `src/config/worker.test.ts` - cursor is accepted without `WORKER_LLM_BASE_URL`
- `docs/04-architecture/worker-layer.md` - cursor column of the §8 SDK table (`8e8def4`)

## Decisions Made

- Cursor wiring from `0778338` was left in place. Anthropic wiring from `8854909` was left in place. The plan sentence that says anthropic and opencode still fail at startup is stale for anthropic.
- The §8 cursor cells already matched the plan, so Task 2 did not get another commit.
- `requirements-completed` is empty. Wiring and the table do not finish LLM-02, LLM-05, or RUN-03. 08-SPEC acceptance still requires the human checkpoint. That checkpoint was not run.
- `08-SPEC.md` still has plan 08-03 unchecked. `STATE.md` and `ROADMAP.md` were not edited.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Left anthropic wired instead of restoring the placeholder**

- **Found during:** Task 1
- **Issue:** The plan says anthropic and opencode still fail at startup, and the Task 1 test list still groups them together. The tree already returns the anthropic runner (`8854909`).
- **Fix:** Tests already expect the anthropic runner and throw only for opencode. No test or factory edit in this close-out. Anthropic was not put back on `unavailable()`.
- **Files modified:** none
- **Verification:** `node --test src/entrypoints/worker/providers.test.ts src/config/worker.test.ts` — 30 passed, 0 failed. `createLlmRunner` cursor case calls `createCursorRunner`. `unavailable()` remains for opencode.
- **Commit:** `0778338` (cursor), `8854909` (anthropic, prior plan)

**2. [Rule 3 - Blocking] Skipped an empty Task 2 commit**

- **Found during:** Task 2
- **Issue:** `8e8def4` already replaced the five `@cursor/sdk` 1.6 cells named in the plan. A second commit would be empty.
- **Fix:** Left `docs/04-architecture/worker-layer.md` unchanged.
- **Files modified:** none
- **Verification:** The JSON output, Workspace, Tools, Key per call, and Child processes cells match the plan's new text. The "Rules for every adapter" list is unchanged.
- **Commit:** `8e8def4`

---

**Total deviations:** 2 (1 stale anthropic expectation, 1 empty-commit skip). **Impact:** Cursor stays enabled. Anthropic stays enabled. OpenCode stays closed. No deployment claim was added.

## Deployment target (OD-5)

Task 3 was skipped by the user. No image was inspected. No Linux binary list, SDK version, model id, or egress hostname was recorded. OD-5 did not happen.

## Credentialed dry run

dry run skipped by user

No Cursor API call was made. `.env` was not read. No key was printed. Probes P1–P8 were not run. Home-directory growth was not recorded.

## TDD Gate Compliance

`0778338` is the green `feat(worker)` commit and includes the cursor provider tests. There is no separate `test(08-03)` commit. The plan's `<done>` line names one feature commit, and this close-out was told not to redo Task 1 when that commit already satisfies it.

## Authentication Gates

None

## Issues Encountered

None

## Known Stubs

`unavailable()` in `src/entrypoints/worker/providers.ts` still throws `provider "opencode" is not available yet`. That placeholder stays until plan 10-02.

## User Setup Required

None - no external service configuration required.

A credentialed dry run and the deployment-target checks (Linux binaries, model id, egress) are still required before the phase 8 exit. They are not claimed here.

## Next Phase Readiness

- Cursor provider wiring and the SDK table are in git. The phase 8 human exit is not.
- OpenCode still throws at startup. Plan 10-02 owns that case.
- `STATE.md` `current_phase` and `ROADMAP.md` were not updated.
- `npm run lint` exited 0 on this close-out (existing warnings only). Plan-owned tests: 30 passed, 0 failed. This close-out did not re-run the full suite.

## Self-Check: PASSED

- `08-03-SUMMARY.md` is the summary next to the plan.
- Commits `0778338` and `8e8def4` are in `git log`.
- `0778338` changes `providers.ts`, `providers.test.ts`, and `src/config/worker.test.ts`.
- `8e8def4` changes only `docs/04-architecture/worker-layer.md`.
- This close-out did not stage the unrelated dirty tree.

---

*Phase: 08-cursor-adapter*
*Completed: 2026-12-16*
