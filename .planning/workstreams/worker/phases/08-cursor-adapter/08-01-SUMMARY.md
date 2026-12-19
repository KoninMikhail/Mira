---
phase: 08-cursor-adapter
plan: "01"
subsystem: llm-adapter
tags: [cursor, filesystem, read-only, glob, checkout]

requires:
  - phase: 03-llm-workspace
    provides: createOpenAiRunner, runLlmContractSuite, and the unwired createLlmRunner placeholder
provides:
  - createCheckoutFs, a read-only @cursor/sdk FileSystem over one checkout directory
  - A verbatim copy of compileGlobPattern so the cursor adapter does not import core
affects: [08-02, 08-03]

tech-stack:
  added: []
  patterns:
    - "Checkout paths are posix. NUL and any .git segment are missing."
    - "A host path is usable only when realpath(host) equals path.join(realRoot, ...segments)."
    - "list, glob, and grep are async generators over a plain string sort."

key-files:
  created:
    - src/adapters/llm/cursor/glob.ts
    - src/adapters/llm/cursor/glob.test.ts
    - src/adapters/llm/cursor/checkout-fs.ts
    - src/adapters/llm/cursor/checkout-fs.test.ts
  modified: []

key-decisions:
  - "Tasks 1 and 2 share one feat commit. The plan says to commit the glob copy with createCheckoutFs."
  - "A .git or NUL path throws FileNotFoundError at / because segmentsOf drops the path before the message is built."
  - "LLM-02 stays open. This plan is only the read-only tree. The agent and the contract suite are 08-02 and 08-03."

patterns-established:
  - "The cursor adapter copies core helpers instead of importing src/core."
  - "write and delete throw ReadOnlyMountError and do not touch the host tree."

requirements-completed: []

duration: 13min
completed: 2026-12-16
---

# Phase 8 Plan 01: Read-only Checkout FileSystem Summary

**Read-only `@cursor/sdk` FileSystem over the checkout: regular files only, plain string order, and writes that always throw**

## Performance

- **Duration:** 13 min
- **Started:** 2026-12-16T11:13:05Z
- **Completed:** 2026-12-16T11:25:41Z
- **Tasks:** 3 (Task 0 was a precondition gate and produced no commit)
- **Files modified:** 4

## Accomplishments

- `createCheckoutFs` lists, stats, globs, greps, and reads only regular files inside the checkout.
- `..`, `.git`, symlinks, and junctions are missing. `write` and `delete` throw `ReadOnlyMountError`.
- `read` refuses files above `maxFileBytes` and returns a `Uint8Array` when the first 8000 bytes contain a NUL.

## Task Commits

Each task was committed atomically:

1. **Task 1: Glob helper copy** - `668e016` (feat, committed with Task 2)
2. **Task 2: createCheckoutFs** - `668e016` (feat)

**Plan metadata:** pending docs commit for this summary.

## Files Created/Modified

- `src/adapters/llm/cursor/glob.ts` - verbatim copy of `src/core/partition/glob.ts` with a new file header
- `src/adapters/llm/cursor/glob.test.ts` - `**`, `*`, `?`, and the documented lack of brace expansion
- `src/adapters/llm/cursor/checkout-fs.ts` - read-only `FileSystem` for `@cursor/sdk`
- `src/adapters/llm/cursor/checkout-fs.test.ts` - containment, order, caps, grep, and read-only errors

## Decisions Made

- Task 1's `<done>` line is "Commit with Task 2", and Task 2 names the only feature commit. Both tasks landed in `668e016`.
- `segmentsOf` returns undefined for a NUL byte or a `.git` segment. `read` then throws `FileNotFoundError` with path `/` (`not found: /`). A `..` climb is normalized first, so `/../../etc/passwd` is `not found: /etc/passwd`.
- `requirements-completed` is empty. LLM-02 is the whole cursor adapter, and plans 08-02 and 08-03 still own the agent, the contract suite, and provider wiring.

## Deviations from Plan

None - plan executed exactly as written.

## TDD Gate Compliance

The new tests were run before the modules existed and failed with `ERR_MODULE_NOT_FOUND`. Implementation then made all 38 tests pass. The plan's `<done>` lines require one `feat(llm)` commit, so there is no separate `test(08-01)` commit.

## Issues Encountered

None

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Ready for 08-02 (`createCursorRunner`). This execution did not start it.
- `STATE.md` was not edited. Phase 6 plan 06-05 is committed, and its dev-stack check is still open, so phase 6 stays incomplete.
- `ROADMAP.md` and `.env` were not edited.

## Self-Check: PASSED

- Files listed under key-files exist on disk.
- Commit `668e016` is in `git log`.

---

*Phase: 08-cursor-adapter*
*Completed: 2026-12-16*
