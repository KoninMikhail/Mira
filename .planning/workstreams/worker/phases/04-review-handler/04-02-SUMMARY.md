---
phase: 04-review-handler
plan: "02"
subsystem: review-handler
tags: [worker, prompts, render, catalog]

requires:
  - phase: 04-review-handler
    provides: PromptMrView, promptMrView, and stripWrappingFence from plan 04-01
provides:
  - Shared template rendering, MR values, thread text, usage summing, and guidance revision
  - Verbatim review and assistant system prompt strings
  - renderReviewPrompt with legacy CI status and failure text
  - FsPromptCatalog that reads both prompt files once and fingerprints them
affects: [04-03, 05-assistant-handler]

tech-stack:
  added: []
  patterns:
    - "Legacy prompt parity lives in src/entrypoints/parity. Worker code does not import adapters."
    - "CI placeholders stay in the review prompt module. Shared helpers cover MR values and the thread."
    - "FsPromptCatalog reads review.v1.md and assistant.v1.md once. Revisions use harnessFingerprint."

key-files:
  created:
    - src/worker/shared/render-template.test.ts
    - src/worker/shared/system-prompts.ts
    - src/worker/shared/index.ts
    - src/worker/handlers/review/prompt.ts
    - src/worker/handlers/review/prompt.test.ts
    - src/adapters/prompts/fs/fingerprint.ts
    - src/adapters/prompts/fs/fs-prompt-catalog.ts
    - src/adapters/prompts/fs/fs-prompt-catalog.test.ts
    - src/adapters/prompts/fs/index.ts
    - src/entrypoints/parity/render-parity.test.ts
  modified:
    - src/worker/shared/render-template.ts

key-decisions:
  - "Prompt parity tests live in src/entrypoints/parity because worker code cannot import the legacy renderer."
  - "CI placeholder text stays in the review prompt module."
  - "FsPromptCatalog reads both prompt files once. A blank profile name returns undefined without calling the lookup."

patterns-established:
  - "renderTemplate blanks an unknown {{key}}. mrValues maps PromptMrView onto the legacy placeholder names."
  - "loadFsPromptCatalog wraps a read failure as Cannot read prompt <file> in <dir>."

requirements-completed: []

duration: 15min
completed: 2026-12-16
---

# Phase 4 Plan 02: Prompt Rendering and Catalog Summary

**Shared prompt rendering, review CI placeholders, and a filesystem catalog that fingerprints review.v4 and assistant.v1**

## Performance

- **Duration:** 15 min
- **Started:** 2026-12-16T08:06:00Z
- **Completed:** 2026-12-16T08:21:00Z
- **Tasks:** 3 (Task 0 was a precondition gate and produced no commit)
- **Files modified:** 11

## Accomplishments

- `renderTemplate`, `mrValues`, and `formatThread` match the legacy renderer for `prompts/review.v1.md`, including the em dash in the empty-guidance and empty-thread strings.
- `renderReviewPrompt` fills `ci.status` and `ci.failures` with the legacy wording, including unread CI, a green run, a red run without logs, and failed jobs with excerpts.
- `loadFsPromptCatalog` reads `review.v1.md` and `assistant.v1.md` once. Revisions are `harnessFingerprint('review.v4', body)` and `harnessFingerprint('assistant.v1', body)`.
- Test count went from 698 to 717. This plan added 19 tests.

## Task Commits

Each task was committed atomically:

1. **Task 1: Shared template rendering and system prompts** - `3c65041` (feat)
2. **Task 2: Review prompt module** - `a3b1a78` (feat)
3. **Task 3: Filesystem PromptCatalog** - `ad450f2` (feat)

**Plan metadata:** pending docs commit for this summary.

## Files Created/Modified

- `src/worker/shared/render-template.ts` - template substitution, MR values, thread text, usage summing, guidance revision
- `src/worker/shared/render-template.test.ts` - the seven helper cases from the plan
- `src/worker/shared/system-prompts.ts` - the four system strings, copied verbatim
- `src/worker/shared/index.ts` - re-exports both shared modules
- `src/worker/handlers/review/prompt.ts` - `renderReviewPrompt` plus the copied CI text helpers
- `src/worker/handlers/review/prompt.test.ts` - unread, green, red-without-logs, and excerpt cases
- `src/entrypoints/parity/render-parity.test.ts` - legacy `renderPrompt` compared with `renderTemplate` and `renderReviewPrompt`
- `src/adapters/prompts/fs/fingerprint.ts` - copy of `harnessFingerprint`
- `src/adapters/prompts/fs/fs-prompt-catalog.ts` - `loadFsPromptCatalog` and `PROMPT_FILES`
- `src/adapters/prompts/fs/fs-prompt-catalog.test.ts` - cache, missing file, profile lookup, fingerprint
- `src/adapters/prompts/fs/index.ts` - barrel for the adapter

## Decisions Made

- Legacy equivalence stays in `src/entrypoints/parity/render-parity.test.ts`. The worker lint rule forbids importing `src/adapters/engine` from `src/worker`.
- CI text stays in `src/worker/handlers/review/prompt.ts`. `mrValues` does not include `ci.*`.
- A blank profile name (`undefined` or `''`) returns `undefined` without calling the lookup. A lookup error for a real name propagates.
- `REV-01` stays open. Plan 04-03 still has the handler, the worker wiring, and the review parity test.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Bare return instead of `return undefined`**
- **Found during:** Task 3 (filesystem PromptCatalog)
- **Issue:** `return undefined` fails `unicorn/no-useless-undefined`. A single `if` that calls `isPresent` twice also warns `mira/hoist-if-calls`.
- **Fix:** Blank names and missing lookup results use a separate `if` and a bare `return`. The results are still `undefined`. Lookup errors are not caught.
- **Files modified:** `src/adapters/prompts/fs/fs-prompt-catalog.ts`
- **Verification:** `npm run lint` and the catalog tests passed
- **Committed in:** `ad450f2`

---

**Total deviations:** 1 auto-fixed (1 blocking)
**Impact on plan:** Lint accepts the catalog. Profile guidance behavior matches the plan.

## TDD Gate Compliance

Each task's tests were written first and failed because the new module or export was missing. The plan's `<done>` line requires one `feat` commit per task, so the red run was not a separate `test(...)` commit. Green commits are `3c65041`, `a3b1a78`, and `ad450f2`.

## Issues Encountered

None in the files this plan was allowed to edit.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Ready for 04-03 (review handler, worker wiring, parity test).
- `src/worker/shared` exports the renderer and the four system strings. `renderReviewPrompt` is ready for the handler.
- `loadFsPromptCatalog` is not wired into the worker entrypoint. Plan 04-03 does that.
- Follow-up, unchanged and not fixed here: `GitWorkspaceProvider` still calls `gitEnv(process.env)` on every git command.

## Tests Added

- `src/worker/shared/render-template.test.ts` — 7
- `src/entrypoints/parity/render-parity.test.ts` — 2 (one for `renderTemplate`, one for `renderReviewPrompt`)
- `src/worker/handlers/review/prompt.test.ts` — 4
- `src/adapters/prompts/fs/fs-prompt-catalog.test.ts` — 6

## Self-Check: PASSED

- All 11 source files from this plan exist on disk.
- Commits `3c65041`, `a3b1a78`, and `ad450f2` are in `git log`.

---

*Phase: 04-review-handler*
*Completed: 2026-12-16*
