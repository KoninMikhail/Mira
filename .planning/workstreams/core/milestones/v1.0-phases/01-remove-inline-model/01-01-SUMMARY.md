---
phase: 01-remove-inline-model
plan: "01"
subsystem: testing
tags: [parity, legacy-engine, thread-message, tool-catalog]

requires:
  - phase: 00-start-gate
    provides: production sign-off before removing the inline model path
provides:
  - Literal review goldens (ReviewResult and request count) shared by the legacy pipeline and the worker handler
  - Legacy engine port shim in src/adapters/engine/legacy-ports.ts
  - MCP catalog typed as WorkerToolCatalog
  - Assistant threads built from the contract ThreadMessage
affects: [01-02, 01-03, core-phase-2]

tech-stack:
  added: []
  patterns:
    - "Legacy inline engine types live in adapters/engine/legacy-ports.ts until that directory is deleted"
    - "AssistantThreadMessage is an alias of the contract ThreadMessage"

key-files:
  created:
    - src/adapters/engine/legacy-ports.ts
  modified:
    - src/entrypoints/parity/fixtures/review-cases.ts
    - src/entrypoints/parity/review-parity.test.ts
    - src/adapters/engine/http/openai-chat-engine.ts
    - src/adapters/engine/http/openai-chat-engine.test.ts
    - src/adapters/engine/http/deepseek-direct.ts
    - src/adapters/engine/http/deepseek-direct.test.ts
    - src/adapters/engine/render-prompt.ts
    - src/entrypoints/typed-dev-deepseek.ts
    - src/entrypoints/parity/assistant-parity.test.ts
    - src/adapters/tools/mcp/mcp-tool-catalog.ts
    - src/entrypoints/main.ts
    - src/core/ports/index.ts
    - src/core/assistant/thread.ts
    - src/core/dispatch/assistant-dispatch.ts

key-decisions:
  - "phase 0 go decision waived by user"
  - "RM-01 is not finished by this plan alone, so requirements-completed stays empty"
  - "ReviewResult stays imported from core/domain because that barrel still re-exports it"
  - "STATE.md and ROADMAP.md were not updated; phase 0 was not marked complete and worker current_phase was not set"

patterns-established:
  - "Pattern: inline engine adapters import ReviewEngine, AssistantEngine, AssistantRequest, ToolCatalog, and ToolDefinition from legacy-ports.ts"
  - "Pattern: McpToolCatalog implements WorkerToolCatalog from worker ports"

requirements-completed: []

duration: 9min
completed: 2026-12-16
---

# Phase 1 Plan 01: Behavior-preserving prep Summary

**Review goldens are frozen as literals, the legacy engine adapters own a port shim, and assistant threads use the contract ThreadMessage, without changing runtime behavior**

## Performance

- **Duration:** 9 min
- **Started:** 2026-12-16T15:59:39Z
- **Completed:** 2026-12-16T16:08:32Z
- **Tasks:** 4 (Task 0 gate plus 3 code tasks)
- **Files modified:** 15

## Accomplishments

- Each review golden case stores the published `ReviewResult` and the model request count. The legacy pipeline and the worker handler both match those literals.
- `src/adapters/engine/legacy-ports.ts` holds the inline engine types. Core no longer defines `ToolCatalog` or `ToolDefinition`. `AssistantThreadMessage` is an alias of the contract `ThreadMessage`.
- The inline path is still in place. This plan does not claim the cutover.

## Task Commits

Each task was committed atomically:

1. **Task 1: Freeze the review goldens** - `d77a7ab` (test)
2. **Task 2: Legacy engine types shim and MCP tool types** - `235bb9c` (refactor)
3. **Task 3: Thread messages use the contract type** - `96c7cf4` (refactor)

**Plan metadata:** this commit (`docs(planning): summarize core 01-01 behavior-preserving prep`)

## Files Created/Modified

- `src/entrypoints/parity/fixtures/review-cases.ts` - required `expected` and `expectedRequests` literals for the four review cases
- `src/entrypoints/parity/review-parity.test.ts` - both sides assert the literals; the old cross-check stays
- `src/adapters/engine/legacy-ports.ts` - shim for the inline engine and tool aliases
- `src/adapters/engine/http/openai-chat-engine.ts` - engine types imported from the shim
- `src/adapters/engine/http/openai-chat-engine.test.ts` - same import move
- `src/adapters/engine/http/deepseek-direct.ts` - same import move
- `src/adapters/engine/http/deepseek-direct.test.ts` - same import move
- `src/adapters/engine/render-prompt.ts` - assistant request types imported from the shim
- `src/entrypoints/typed-dev-deepseek.ts` - `ReviewEngine` imported from the shim
- `src/entrypoints/parity/assistant-parity.test.ts` - `AssistantRequest` imported from the shim
- `src/adapters/tools/mcp/mcp-tool-catalog.ts` - implements `WorkerToolCatalog`; class name `McpToolCatalog` unchanged
- `src/entrypoints/main.ts` - chat engine and prompt version take `WorkerToolCatalog`
- `src/core/ports/index.ts` - `ToolCatalog` and `ToolDefinition` removed; `AssistantThreadMessage` aliases `ThreadMessage`
- `src/core/assistant/thread.ts` - builds `ThreadMessage[]`
- `src/core/dispatch/assistant-dispatch.ts` - dispatch input thread is `ThreadMessage[]`

## Decisions Made

- phase 0 go decision waived by user. `00-01-SUMMARY.md` was not created and no go decision was written.
- `ReviewResult` is still re-exported by `src/core/domain/index.ts`, so the shim imports it from there together with `ReviewContext`.
- `requirements-completed` stays empty. RM-01 needs plans 01-02 and 01-03 as well.
- Worker `STATE.md` `current_phase` was not set. Phase 0 was not marked complete. The cutover is not claimed.

## Deviations from Plan

### Auto-fixed Issues

None - the shipped code follows the task actions.

### Waived check

**1. Task 0 check 1 waived by the user**

- **Found during:** Task 0
- **Issue:** `.planning/workstreams/core/milestones/v1.0-phases/00-start-gate/00-01-SUMMARY.md` does not exist, so `^Decision: go` has no match.
- **Fix:** None. The file was not created.
- **Recorded:** phase 0 go decision waived by user
- **Checks 2–8:** passed before Tasks 1–3 (see below).

### Verification note (not changed)

**2. Plan-level import scan is not empty**

- **Found during:** plan verification
- **Issue:** `rg` for `from '.*core/ports/index.ts'` under `src/entrypoints/parity` still matches `review-parity.test.ts`, which imports `PublishInput` and `Publisher`.
- **Fix:** Not applied. Those types stay in core, and this plan keeps the legacy pipeline half. Moving them would be unrelated.
- **Engine-type must-have:** no file outside `src/core` imports `ReviewEngine`, `AssistantEngine`, `AssistantRequest`, `ToolCatalog`, or `ToolDefinition` from `src/core/ports`. `src/adapters/engine` and `src/adapters/tools` have no `core/ports` import.

---

**Total deviations:** 1 waived check, 1 verification note left as-is
**Impact on plan:** Runtime behavior is unchanged. The inline path is still present.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Known Stubs

None.

## TDD Gate Compliance

The plan frontmatter is `type: tdd`, and Tasks 1 and 3 set `tdd="true"`. Each task's `<done>` line requires one commit, and Task 3 says not to add a test. There is no separate RED commit before a GREEN commit. Task 1's single `test(parity)` commit both records the literals and asserts them.

## Next Phase Readiness

Ready for `01-02`. The review goldens, the legacy shim, and the `ThreadMessage` alias are in place. `ReviewEngine`, `AssistantEngine`, and `AssistantRequest` are still declared in `src/core/ports` for the inline path. RM-01 is not complete.

## Self-Check: PASSED

- FOUND: `src/adapters/engine/legacy-ports.ts`
- FOUND: `src/entrypoints/parity/fixtures/review-cases.ts`
- FOUND: `d77a7ab`
- FOUND: `235bb9c`
- FOUND: `96c7cf4`

## Task 0 results

1. Waived. phase 0 go decision waived by user.
2. Six matches in `src/core/ports/index.ts`: `ReviewEngine`, `AssistantThreadMessage`, `AssistantRequest`, `AssistantEngine`, `ToolDefinition`, `ToolCatalog`.
3. `WorkerToolDefinition` and `WorkerToolCatalog` in `src/worker/ports/tools.ts`. `src/worker/ports/index.ts` re-exports `./tools.ts`.
4. `export interface ThreadMessage` in `src/contracts/worker/context.ts` with `role: 'mira' | 'user'`, `author?: string`, `body: string`.
5. `REVIEW_CASES` in `review-cases.ts`. `createReviewPipeline` and `OpenAiChatEngine` in `review-parity.test.ts`.
6. `AssistantRequest` in `assistant-parity.test.ts`.
7. `AssistantThreadMessage` in `assistant-dispatch.ts`.
8. `npm run typecheck`, `npm run lint`, and `npm test` exited 0 (1148 tests, 1147 pass, 1 skipped, 0 fail).

---

*Phase: 01-remove-inline-model*
*Completed: 2026-12-16*
