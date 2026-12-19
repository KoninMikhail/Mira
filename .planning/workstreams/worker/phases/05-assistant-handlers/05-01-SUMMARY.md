---
phase: 05-assistant-handlers
plan: "01"
subsystem: assistant-handlers
tags: [worker, assistant, describe, prompt, parity]

requires:
  - phase: 04-review-handler
    provides: formatThread, mrValues, promptMrView, guidanceRevision, assistant system prompts, and the handler context
provides:
  - renderAssistantPrompt and runAssistant for describe and reply
  - createDescribeHandler and unwrapDescription
  - Parity of prompts/assistant.v1.md against the legacy renderer
affects: [05-assistant-handlers]

tech-stack:
  added: []
  patterns:
    - "runAssistant is the single text model call shared by describe and reply."
    - "Assistant prompt parity lives in src/entrypoints/parity because worker code cannot import the legacy renderer."

key-files:
  created:
    - src/worker/handlers/assistant-prompt.ts
    - src/worker/handlers/assistant-prompt.test.ts
    - src/entrypoints/parity/assistant-parity.test.ts
    - src/worker/handlers/describe/handle-describe.ts
    - src/worker/handlers/describe/handle-describe.test.ts
    - src/worker/handlers/describe/index.ts
  modified:
    - src/worker/handlers/index.ts

key-decisions:
  - "runAssistant renders chat placeholders through formatThread and mrValues, makes one text call, and trims the reply. LlmError propagates."
  - "Tools switch to ASSISTANT_SYSTEM_TOOLS only when the catalog is non-empty and the runner supports tools. workspaceDir follows the review handler."
  - "createDescribeHandler is exported and not registered. Plan 05-02 registers describe and reply."

patterns-established:
  - "Describe and reply share runAssistant. Kind-specific tails and output mapping stay in the handler."
  - "Empty assistant text is a permanent output failure before fence stripping."

requirements-completed: [DSC-01]

duration: 10min
completed: 2026-12-16
---

# Phase 5 Plan 01: Assistant Prompt and Describe Summary

**Shared assistant prompt composition and a describe handler that returns the fence-stripped MR description**

## Performance

- **Duration:** 10 min
- **Started:** 2026-12-16T08:43:46Z
- **Completed:** 2026-12-16T08:53:40Z
- **Tasks:** 3 (Task 0 was a precondition gate and produced no commit)
- **Files modified:** 7

## Accomplishments

- `renderAssistantPrompt` fills `chat.kind`, `chat.user_message`, and `chat.thread` on top of the shared MR placeholders.
- `runAssistant` reads the workspace diff and rules, makes one `output: { type: 'text' }` call, and returns `text.trim()`.
- `createDescribeHandler` returns `{ description }` after `unwrapDescription`. Empty model text and an empty unwrapped body are permanent output failures.
- On `prompts/assistant.v1.md`, the worker renderer matches the legacy adapter for `rewrite-description`, `thread`, and `root`.
- Test count went from 736 to 749. This plan added 13 tests.

## Task Commits

Each task was committed atomically:

1. **Task 1: Shared assistant prompt** - `c6842a3` (feat)
2. **Task 2: describe handler** - `a9a87bb` (feat)

**Plan metadata:** the docs commit that adds this summary.

## Files Created/Modified

- `src/worker/handlers/assistant-prompt.ts` - `renderAssistantPrompt` and `runAssistant`
- `src/worker/handlers/assistant-prompt.test.ts` - placeholder, trim, tools, and `LlmError` cases
- `src/entrypoints/parity/assistant-parity.test.ts` - legacy adapter versus worker on `prompts/assistant.v1.md`
- `src/worker/handlers/describe/handle-describe.ts` - `createDescribeHandler` and `unwrapDescription`
- `src/worker/handlers/describe/handle-describe.test.ts` - description, fence, empty output, and thread cases
- `src/worker/handlers/describe/index.ts` - barrel for the describe handler
- `src/worker/handlers/index.ts` - exports `createDescribeHandler` and `unwrapDescription`

## Decisions Made

- One text call, no retry. `LlmError` leaves `runAssistant` unchanged.
- `workspaceDir` is copied onto the task when `llm.capabilities.workspace` is true, the same way the review handler does it. Current LLM adapters do not read that field yet.
- The describe handler is exported from `src/worker/handlers/index.ts` and is not registered in the worker process. Plan 05-02 owns registration.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] Set `workspaceDir` when the runner can use a checkout**
- **Found during:** Task 1 (shared assistant prompt)
- **Issue:** The spec's `runAssistant` steps name the system prompt and `output: { type: 'text' }`. They do not mention `LlmTask.workspaceDir`. The review handler sets it whenever `capabilities.workspace` is true, which is how a workspace-capable runner receives the checkout.
- **Fix:** `runAssistant` sets `task.workspaceDir` from the open workspace under that same condition. Tools still follow the review usable-catalog rule.
- **Files modified:** `src/worker/handlers/assistant-prompt.ts`
- **Verification:** Assistant prompt tests passed. Default fake runner has `workspace: false`, so the scripted tasks do not gain the field.
- **Committed in:** `c6842a3`

---

**Total deviations:** 1 auto-fixed (1 missing critical)
**Impact on plan:** The assistant task matches the review task shape for workspace-capable runners. No extra files. No legacy code changed.

## TDD Gate Compliance

The plan frontmatter is `type: tdd`, and each task says `tdd="true"`. Tests were written first and failed because the implementation modules were missing. Each task's `<done>` line requires one `feat(worker)` commit, so the red run was not a separate `test(...)` commit. Task 1 is `c6842a3`. Task 2 is `a9a87bb`.

## Issues Encountered

None in the files this plan was allowed to edit.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Ready for 05-02: reply handler, optional CI tail, and worker registration of describe and reply.
- `createDescribeHandler` is exported and unregistered. `runAssistant` accepts a describe or reply command.
- Follow-up, unchanged and not fixed here: `GitWorkspaceProvider` still calls `gitEnv(process.env)` on every git command.
- `test/integration/worker-transport.test.ts` keeps the local `disabledPrompts` stub from `aa1c9c5`. This plan did not touch that file.

## Tests Added

- `src/worker/handlers/assistant-prompt.test.ts` — 4
- `src/entrypoints/parity/assistant-parity.test.ts` — 3
- `src/worker/handlers/describe/handle-describe.test.ts` — 6

## Self-Check: PASSED

- All 7 source files from this plan exist on disk.
- Commits `c6842a3` and `a9a87bb` are in `git log`.

---

*Phase: 05-assistant-handlers*
*Completed: 2026-12-16*
