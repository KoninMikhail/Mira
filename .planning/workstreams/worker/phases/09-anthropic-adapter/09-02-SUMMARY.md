---
phase: 09-anthropic-adapter
plan: "02"
subsystem: llm-adapter
tags: [anthropic, worker, provider-factory, worker-llm-base-url]

requires:
  - phase: 09-anthropic-adapter
    provides: createAnthropicRunner from plan 09-01
  - phase: 08-cursor-adapter
    provides: createCursorRunner already wired in createLlmRunner
provides:
  - createLlmRunner returns the anthropic runner, with or without WORKER_LLM_BASE_URL
  - Reference text for the anthropic meaning of WORKER_LLM_BASE_URL
affects: [10-opencode-adapter]

tech-stack:
  added: []
  patterns:
    - "Anthropic wiring stays in the worker entrypoint factory. core does not import the SDK."
    - "The api key is secretFromEnv(config.llmKeyEnv) and is read on the first request."
    - "baseUrl is passed only when llmBaseUrl is set. The adapter default stays https://api.anthropic.com."

key-files:
  created: []
  modified:
    - src/entrypoints/worker/providers.ts
    - src/entrypoints/worker/providers.test.ts
    - docs/03-reference/environment.md

key-decisions:
  - "Cursor stays on createCursorRunner. Only opencode still throws provider is not available yet."
  - "LLM-03 stays open. Provider wiring is done. The credentialed dry run is not."

patterns-established:
  - "Optional anthropic base URL is spread into createAnthropicRunner only when config.llmBaseUrl is present."

requirements-completed: []

duration: 8min
completed: 2026-12-16
---

# Phase 9 Plan 02: Anthropic Provider Wiring Summary

**Worker factory returns the Anthropic runner for provider anthropic, and the env reference documents the optional host root.**

## Performance

- **Duration:** 8 min
- **Started:** 2026-12-16T14:32:55Z
- **Completed:** 2026-12-16T14:37:00Z
- **Tasks:** 3 (preconditions, wiring, docs). The human dry run was not run.
- **Files modified:** 3

## Accomplishments

- `createLlmRunner` returns `createAnthropicRunner` for `provider: 'anthropic'`, with or without `llmBaseUrl`.
- The key is `secretFromEnv(config.llmKeyEnv, env)` and is not read while the runner is constructed.
- `docs/03-reference/environment.md` states that `WORKER_LLM_BASE_URL` is optional for anthropic, defaults to `https://api.anthropic.com`, is a host root without `/v1`, and that `ANTHROPIC_BASE_URL` and `ANTHROPIC_API_KEY` are ignored.

## Task Commits

Each task was committed atomically:

1. **Task 1: Provider wiring** - `8854909` (feat)
2. **Task 2: Reference docs** - `9eb0110` (docs)

Task 0 matched checks 1–3 and 6. Check 5 matched: `WORKER_LLM_BASE_URL` is in `docs/03-reference/environment.md`. Check 4 did not match the planned count; see Deviations.

**Plan metadata:** this summary commit (docs)

_Note: TDD tasks may have multiple commits (test → feat → refactor)_

## Files Created/Modified

- `src/entrypoints/worker/providers.ts` - anthropic case calls `createAnthropicRunner`
- `src/entrypoints/worker/providers.test.ts` - no base URL, base URL, and lazy key file
- `docs/03-reference/environment.md` - anthropic sentence on the `WORKER_LLM_BASE_URL` row

## Decisions Made

- Cursor was left on `createCursorRunner`. The plan text still said cursor should throw `provider "cursor" is not available yet`. That text is stale after phase 8.
- `requirements-completed` is empty. Wiring alone does not finish LLM-03. 09-SPEC acceptance still requires a credentialed dry run recorded in this summary.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Left cursor wired instead of restoring the placeholder**

- **Found during:** Task 0 / Task 1
- **Issue:** Plan check 4 expected one `secretFromEnv(config.llmKeyEnv)`. The tree has two: openai and cursor. The plan tests still expected cursor to throw `not available yet`.
- **Fix:** Cursor was already wired in phase 8 (`0778338`). Cursor was left wired. Only opencode still throws. This was an authorized deviation, not a rollback.
- **Files modified:** none in this leftover close-out. The wiring commit is `8854909`.
- **Verification:** `8854909` changes only `providers.ts` and `providers.test.ts`. Cursor stays on `createCursorRunner`. `unavailable()` remains for opencode.
- **Commit:** `8854909`

**Total deviations:** 1 authorized (cursor already wired). **Impact:** anthropic is enabled without undoing the cursor provider.

## Credentialed dry run

dry run skipped by user

No Anthropic API call was made. `.env` was not read. No key was printed. The phase exit dry run did not happen.

## TDD Gate Compliance

`8854909` is the green `feat(worker)` commit and includes the provider tests. There is no separate `test(09-02)` commit. The plan's `<done>` line names one feature commit, and this close-out was told not to redo Task 1.

## Authentication Gates

None

## Issues Encountered

None

## Known Stubs

`unavailable()` in `src/entrypoints/worker/providers.ts` still throws `provider "opencode" is not available yet`. That placeholder is the planned OpenCode gap, not an anthropic stub.

## User Setup Required

None - no external service configuration required.

A credentialed dry run (text, json schema, one tool round) is still required before the phase 9 exit. It is not claimed here.

## Next Phase Readiness

- LLM-03 provider wiring is done. The credentialed dry run is not.
- `STATE.md` and `ROADMAP.md` were not updated. `current_phase` stays 7. Phase 9 exit still requires the dry run.
- `npm run lint` exited 0 on this close-out. The wiring commit's suite was 1084 passed, 0 failed. This close-out did not re-run the full suite.

## Self-Check: PASSED

- `09-02-SUMMARY.md` is the summary next to the plan.
- Commits `8854909` and `9eb0110` are in `git log`.
- `9eb0110` changes only `docs/03-reference/environment.md`, one hunk, the `WORKER_LLM_BASE_URL` row.

---

*Phase: 09-anthropic-adapter*
*Completed: 2026-12-16*
