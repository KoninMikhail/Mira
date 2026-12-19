---
phase: 06-agent-and-tools
plan: "01"
subsystem: worker
tags: [harness, review-mode, agent, workspace]

requires:
  - phase: 05-docs
    provides: documented harness format and a green worker that loads packs
provides:
  - review.mode chunked or agent on pack.yml, default chunked
  - optional agent prompt files, required together when mode is agent
  - startup refusal when a routed agent pack runs on an engine without workspace access
  - one model call for the whole MR in agent mode, with the base SHA and no diff
affects: [06-02, 06-03]

tech-stack:
  added: []
  patterns:
    - "Optional harness files inherit file by file and stay off the required-file list"
    - "Agent mode replaces the chunk budget with one unit and drops the unified diff block"

key-files:
  created:
    - harness/default/system/review-agent.md
    - harness/default/prompts/review-agent.md
  modified:
    - src/worker/ports/harness.ts
    - src/worker/harness/manifest.ts
    - src/worker/harness/build-catalog.ts
    - src/worker/harness/revision.ts
    - src/worker/harness/check-engine.ts
    - src/worker/handlers/review/handle-review.ts
    - src/worker/shared/render-template.ts

key-decisions:
  - "review.mode defaults to chunked; the built-in default pack stays chunked and ships both agent files"
  - "A missing agent file at runtime throws Error, not HarnessError, because the build check already rejected that pack"
  - "MCP stays out of this plan"

patterns-established:
  - "EngineInfo.capabilities.workspace gates review.mode agent for routed packs that support the engine"
  - "mr.base_sha is the diff base SHA, copied into every review unit"

requirements-completed: [AGT-01, AGT-02, AGT-03]

duration: 14min
completed: 2026-12-18
---

# Phase 6 Plan 1: Agent review mode Summary

**`review.mode: agent` makes one model call for the whole MR, without the diff, on engines that can read the checkout**

## Performance

- **Duration:** 14 min
- **Started:** 2026-12-18T20:54:00Z
- **Completed:** 2026-12-18T21:08:00Z
- **Tasks:** 3 (plus a precondition check)
- **Files modified:** 23

## Accomplishments

- `pack.yml` accepts `review.mode` `chunked` or `agent`. Anything else fails with `review.mode must be chunked or agent`. The default is `chunked`.
- Agent mode, after inheritance, requires both `system/review-agent.md` and `prompts/review-agent.md`. An empty optional file fails with the same empty-file error as a required file. The pack revision changes when the mode or an agent file changes.
- A routed agent pack on an engine without workspace access stops startup and names the pack and the engine. A pack that does not support that engine is skipped.
- An agent review is one call even with a tiny `maxChunkTokens`. The user message has the base SHA and the file list, and no `# Unified diff`. Ignored files still produce an empty review. Invalid JSON is retried up to `review.attempts`.
- The built-in `default` pack stays `chunked` and ships both agent files. `prompts/review-agent.md` is the chunked review prompt with the local-diff line replaced by the base-SHA instruction from the spec.

## Task Commits

Each task was committed atomically:

1. **Task 1: review.mode and optional agent files** - `e67f458` (feat)
2. **Task 2: workspace capability check** - `4b49f96` (feat)
3. **Task 3: agent path, base SHA, built-in agent files** - `2b47f0f` (feat)

**Plan metadata:** committed with this summary.

_Note: TDD tasks were not split into a separate RED commit. See Deviations._

## Files Created/Modified

- `src/worker/ports/harness.ts` - `ReviewMode`, `PackFiles`, optional agent file names
- `src/worker/harness/manifest.ts` - `parseMode`
- `src/worker/harness/defaults.ts` - `mode: 'chunked'`
- `src/worker/harness/revision.ts` - hash includes `review.mode` and optional files
- `src/worker/harness/build-catalog.ts` - inherit optional files; `assertAgentFiles`
- `src/worker/harness/check-engine.ts` - `EngineInfo.capabilities`; workspace check
- `src/adapters/harness/fs/read-harness-tree.ts` - reads optional agent files when present
- `src/worker/shared/render-template.ts` - `{{mr.base_sha}}`
- `src/worker/handlers/review/handle-review.ts` - one call, no diff, agent prompts
- `src/worker/handlers/review/partition.ts` - copies `baseSha` into each unit
- `harness/default/system/review-agent.md` - built-in agent system text
- `harness/default/prompts/review-agent.md` - review prompt with the checkout diff command
- `src/worker/testing/fakes.ts` - pack file overrides accept optional agent files

## Decisions Made

- The built-in pack does not switch to agent mode. Operators set `review.mode: agent` on a pack that extends `default`, which already has both files.
- `assertAgentFiles` is a private function in `build-catalog.ts` so the inheritance check stays next to file resolution.
- Docs for `review.mode` stay with 06-03 (`harness.md`). This plan does not edit `docs/`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Full review objects in existing tests omitted `mode`**
- **Found during:** Task 1
- **Issue:** `DEFAULT_REVIEW_SETTINGS` gained `mode`. Deep-equals of the whole review object failed in `build-catalog.test.ts` and `builtin-harness.test.ts`.
- **Fix:** Expected objects include `mode: 'chunked'`. The built-in assertion moved into the Task 1 commit so `npm test` stayed green. Task 3 added the agent-file checks on the same test file.
- **Files modified:** `src/worker/harness/build-catalog.test.ts`, `src/entrypoints/worker/builtin-harness.test.ts`
- **Verification:** `npm test` passed after Task 1 and again after Task 3
- **Committed in:** `e67f458` (Task 1 commit)

**2. [Rule 3 - Blocking] Other prompt views lacked `baseSha`**
- **Found during:** Task 3
- **Issue:** `PromptMrView.baseSha` is required, so `ReviewUnitContext` fixtures that only set `headSha` would not typecheck.
- **Fix:** `partition.test.ts` and `prompt.test.ts` set `baseSha`.
- **Files modified:** `src/worker/handlers/review/partition.test.ts`, `src/worker/handlers/review/prompt.test.ts`
- **Verification:** `npm run typecheck` passed
- **Committed in:** `2b47f0f` (Task 3 commit)

---

**Total deviations:** 2 auto-fixed (2 blocking)
**Impact on plan:** Both keep existing chunked tests compiling and green. No new behavior beyond the spec.

### TDD commits

`workflow.tdd_mode` is on, and each task is `tdd="true"`. Tests were written from the plan before the matching production code. Task 1's new tests failed (11 failures) and Task 2's workspace test failed before the implementation edit. Task 3's tests and handler landed in one edit; the first full run of that task was green. No `test(06-01)` RED commit was made: `verify-change` requires a green typecheck, lint, and test before every commit, and each task's done line names one `feat(worker)` commit.

### Task 0

`rg -n "mode" src/worker/harness/manifest.ts` matches the substring inside `models`. A word-boundary search finds no `review.mode`. The other precondition checks passed: phase 05-02 summary exists, `routed()`, `homeDir`, and `params` exist, `EngineInfo` had `name` and `validateParams` and no `capabilities`, and `git status --porcelain -- src harness` was empty.

## Issues Encountered

None

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Ready for `06-02` (MCP servers in packs). This plan did not add `mcp` on `HarnessPack`.
- Chunked reviews still send one call per diff unit, including the `# Unified diff` block. The existing handler tests stayed green.
- `docs/03-reference/harness.md` does not mention `review.mode` yet. 06-03 owns that.

## Self-Check: PASSED

- Task commits exist: `e67f458`, `4b49f96`, `2b47f0f`.
- Created files exist: `harness/default/system/review-agent.md`, `harness/default/prompts/review-agent.md`.
- `rg -n "node:fs|from 'yaml'" src/worker/harness` has no match.
- `npm run typecheck`, `npm run lint`, `npm test` (1121 pass, 1 skipped), and `npm run build` passed on the Task 3 tree.
- Unrelated dirty files under `.agents/` and untracked `.planning/workstreams/core/config.json` were not staged.

---
*Phase: 06-agent-and-tools*
*Completed: 2026-12-18*
