---
phase: 05-assistant-handlers
plan: "02"
subsystem: assistant-handlers
tags: [worker, reply, ci, registry]

requires:
  - phase: 05-assistant-handlers
    provides: renderAssistantPrompt, runAssistant, and createDescribeHandler
  - phase: 04-review-handler
    provides: review CI status and failure text, and the registered review handler
provides:
  - ciStatusText and ciFailuresText shared by the review prompt and reply
  - createReplyHandler and formatCiSection
  - Worker registration of review, describe, and reply
affects: [06-core-bridge]

tech-stack:
  added: []
  patterns:
    - "CI status and failure lines live in src/worker/shared/ci-text.ts."
    - "formatCiSection is empty unless the reply command includes ci."

key-files:
  created:
    - src/worker/shared/ci-text.ts
    - src/worker/shared/ci-text.test.ts
    - src/worker/handlers/reply/handle-reply.ts
    - src/worker/handlers/reply/handle-reply.test.ts
    - src/worker/handlers/reply/index.ts
  modified:
    - src/worker/shared/index.ts
    - src/worker/handlers/review/prompt.ts
    - src/worker/handlers/review/prompt.test.ts
    - src/worker/handlers/index.ts
    - src/entrypoints/worker/main.ts

key-decisions:
  - "CI status and failure text moved to shared helpers. Review prompt output is unchanged."
  - "formatCiSection returns an empty string when payload.ci is missing, so posted text stays the same until core sends CI."
  - "The worker registers review, describe, and reply. worker.started logs those three kinds."

patterns-established:
  - "Reply reuses runAssistant. The only reply-specific tail is the optional CI section."
  - "Empty trimmed assistant text is a permanent output failure. Core still adds REPLY_MARKER."

requirements-completed: [RPL-01]

duration: 8min
completed: 2026-12-16
---

# Phase 5 Plan 02: Reply Handler Summary

**Reply handler returns trimmed assistant text, appends a CI section only when the command includes CI, and the worker registers review, describe, and reply**

## Performance

- **Duration:** 8 min
- **Started:** 2026-12-16T08:55:00Z
- **Completed:** 2026-12-16T09:03:14Z
- **Tasks:** 4 (Task 0 was a precondition gate and produced no commit)
- **Files modified:** 10

## Accomplishments

- `ciStatusText` and `ciFailuresText` live in `src/worker/shared/ci-text.ts`. The review prompt calls them. Placeholder output is unchanged.
- `formatCiSection` is `''` when CI is absent. A green or red snapshot becomes a `# CI status` block between the diff and the rules.
- `createReplyHandler` returns `{ body }` from the trimmed model text. An empty reply is `HandlerFailure` permanent/output `LLM assistant reply was empty`.
- The worker registry is `review`, `describe`, and `reply`. `worker.started` logs the same list.
- Test count went from 749 to 757. This plan added 8 net tests (4 CI text, 7 reply, 3 review prompt cases moved out).

## Task Commits

Each task was committed atomically:

1. **Task 1: Move CI text helpers to shared** - `c720cad` (refactor)
2. **Task 2: reply handler** - `7e09723` (feat)
3. **Task 3: Register all kinds** - `7236702` (feat)

**Plan metadata:** the docs commit that adds this summary.

## Files Created/Modified

- `src/worker/shared/ci-text.ts` - `ciStatusText` and `ciFailuresText`
- `src/worker/shared/ci-text.test.ts` - unread, green, red-without-logs, and excerpt cases
- `src/worker/shared/index.ts` - re-exports the CI helpers
- `src/worker/handlers/review/prompt.ts` - review placeholders call the shared helpers
- `src/worker/handlers/review/prompt.test.ts` - one integration case through `renderReviewPrompt`
- `src/worker/handlers/reply/handle-reply.ts` - `createReplyHandler` and `formatCiSection`
- `src/worker/handlers/reply/handle-reply.test.ts` - body, channel, CI placement, and empty output
- `src/worker/handlers/reply/index.ts` - barrel for the reply handler
- `src/worker/handlers/index.ts` - exports `createReplyHandler` and `formatCiSection`
- `src/entrypoints/worker/main.ts` - registers the three handlers and logs their kinds

## Decisions Made

- The moved CI functions take `CiContext | undefined` instead of the review unit. Bodies and strings stay the same, including an empty excerpt with no fence.
- `formatCiSection` uses `isPresent` for a missing `ci`. The section is `\n\n# CI status\n` plus the status line and the failures line.
- Reply does not post and does not add `REPLY_MARKER`. The output is `{ body: text }` plus degradations, usage when the runner reported it, and `promptRevision`.
- Registration order is review, then describe, then reply.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Updated the review prompt tests the frontmatter list omitted**
- **Found during:** Task 1 (move CI text helpers)
- **Issue:** The task action says to move the four CI tests out of `src/worker/handlers/review/prompt.test.ts` and keep one integration case. That file is not in `files_modified`.
- **Fix:** The four cases now call `ciStatusText` and `ciFailuresText`. `prompt.test.ts` keeps one `renderReviewPrompt` case for a red run with excerpts.
- **Files modified:** `src/worker/handlers/review/prompt.test.ts`
- **Verification:** The shared cases and the integration case passed. Review prompt strings are unchanged.
- **Committed in:** `c720cad`

---

**Total deviations:** 1 auto-fixed (1 blocking)
**Impact on plan:** The test move the task asked for. No other files outside the task actions were edited.

## TDD Gate Compliance

The plan frontmatter is `type: tdd`. Task 1 and Task 2 are `tdd="true"`. Tests were written first and failed because `ci-text.ts` and `handle-reply.ts` were missing. Each task's `<done>` line requires one commit, so the red run was not a separate `test(...)` commit. Task 1 is `c720cad`. Task 2 is `7e09723`. Task 3 is wiring and is `7236702`.

## Issues Encountered

None in the files this plan was allowed to edit.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Phase 5 is complete. Ready for phase 6 (core bridge). Describe and reply are registered.
- A reply without `payload.ci` has no CI section, so posted text stays the same until core chooses to send CI.
- Follow-up, unchanged and not fixed here: `GitWorkspaceProvider` still calls `gitEnv(process.env)` on every git command.
- `test/integration/worker-transport.test.ts` was not modified.

## Tests Added

- `src/worker/shared/ci-text.test.ts` — 4
- `src/worker/handlers/reply/handle-reply.test.ts` — 7
- `src/worker/handlers/review/prompt.test.ts` — 4 cases replaced by 1 integration case

## Self-Check: PASSED

- `src/worker/shared/ci-text.ts`, `src/worker/shared/ci-text.test.ts`, `src/worker/handlers/reply/handle-reply.ts`, `src/worker/handlers/reply/handle-reply.test.ts`, and `src/worker/handlers/reply/index.ts` exist on disk.
- Commits `c720cad`, `7e09723`, and `7236702` are in `git log`.

---

*Phase: 05-assistant-handlers*
*Completed: 2026-12-16*
