---
phase: 01-harness-packs
plan: "01"
subsystem: worker
tags: [harness, yaml, packs, worker]

requires:
  - phase: core-v1.1
    provides: policy-config rejects a removed discovery key; poller entrypoint is gone
provides:
  - Harness port, pure pack resolver, and filesystem reader
  - Built-in harness/ tree with today's system strings and prompts without a stack profile
affects: [01-02, worker-handlers, worker-config]

tech-stack:
  added: []
  patterns:
    - "Pure resolver in src/worker/harness; YAML and disk I/O only in src/adapters/harness/fs"
    - "HarnessError messages always start with 'harness: '"

key-files:
  created:
    - src/worker/ports/harness.ts
    - src/worker/harness/build-catalog.ts
    - src/adapters/harness/fs/read-harness-tree.ts
    - harness/harness.yml
  modified:
    - scripts/lint/oxlint-plugin.mjs

key-decisions:
  - "Task 0 check 1 is stale: rejecting a discovery key plus a missing poller is the merged core v1.1 proof"
  - "The filesystem reader comment does not name src/worker/harness, so the adapter import check stays clean"

patterns-established:
  - "Settings inherit from the root of extends down; each file comes from the nearest pack that has it"
  - "Pack revision is <name>@<sha8> over resolved files and settings"

requirements-completed: [HAR-01, HAR-02, HAR-03, HAR-04, HAR-05, HAR-06]

duration: 21min
completed: 2026-12-18
---

# Phase 1 Plan 01: Harness packs Summary

**Pure harness catalog, filesystem reader, and a built-in default pack that is not wired into the worker yet.**

## Performance

- **Duration:** 21 min
- **Started:** 2026-12-18T13:27:00Z
- **Completed:** 2026-12-18T13:48:00Z
- **Tasks:** 6 (Task 0 was a gate, no commit)
- **Files modified:** 24

## Accomplishments

- Added the harness port and a pure resolver (`buildHarnessCatalog`) that imports no `node:fs` and no `yaml`.
- Added `readHarnessTree`, which returns plain YAML data and the six pack files when they exist.
- Added `harness/default` with the four current system strings and the review/assistant prompts, with the stack-profile section replaced.

## Task Commits

1. **Task 1: Port and defaults** - `60a349e` (feat)
2. **Task 2: Manifest and pack.yml parsers** - `8a13508` (feat)
3. **Task 3: Model matching and pack revision** - `096ddd5` (feat)
4. **Task 4: Build the catalog** - `3946a3f` (feat)
5. **Task 5: Filesystem reader** - `71c76c5` (feat)
6. **Task 6: Built-in harness tree** - `023767f` (feat)

**Plan metadata:** docs commit that adds this summary

## Files Created/Modified

- `src/worker/ports/harness.ts` - pack, catalog, raw tree, and `HarnessError`
- `src/worker/harness/defaults.ts` - built-in settings and limits
- `src/worker/harness/manifest.ts` - strict `harness.yml` and `pack.yml` parsers
- `src/worker/harness/match.ts` - `*` model patterns
- `src/worker/harness/revision.ts` - `<name>@<sha8>`
- `src/worker/harness/build-catalog.ts` - extends, inheritance, model rules
- `src/worker/harness/index.ts` - re-exports
- `src/adapters/harness/fs/read-harness-tree.ts` - directory reader
- `src/adapters/harness/fs/index.ts` - reader export
- `scripts/lint/oxlint-plugin.mjs` - `adapters/harness` is a worker adapter (`prompts` left that list)
- `harness/**` - built-in manifest and default pack (8 files)
- Tests: `manifest.test.ts` (21), `match.test.ts` (1), `revision.test.ts` (6), `build-catalog.test.ts` (16), `read-harness-tree.test.ts` (6), `builtin-harness.test.ts` (3)

## Tests added

53. Suite went from 1020 tests (1019 pass, 1 skipped) to 1073 (1072 pass, 1 skipped).

## Deviations from Plan

### Auto-fixed Issues

**1. [Task 0 - stale check] `discovery` still appears because it is rejected**

- **Found during:** Task 0 check 1
- **Issue:** `rg discovery src/config/policy-config.ts` matches the rejection of a removed key. The plan expected no match.
- **Fix:** None in code. The user confirmed that this rejection, plus the absent `src/entrypoints/poller`, is the merged core v1.1 state. `policy-config.ts` was not edited.
- **Files modified:** none
- **Commit:** none

**2. [Rule 1 - lint] ReadonlyArray for the match table**

- **Found during:** Task 3
- **Issue:** `readonly [pattern, model, expected][]` fails oxlint `typescript(array-type)`.
- **Fix:** `ReadonlyArray<[pattern: string, model: string, expected: boolean]>`.
- **Files modified:** `src/worker/harness/match.test.ts`
- **Commit:** `096ddd5`

**3. [Rule 1 - lint] single-statement for without braces**

- **Found during:** Task 4
- **Issue:** oxlint `curly` rejects braces around the one-statement depth-chain loop.
- **Fix:** Removed the braces.
- **Files modified:** `src/worker/harness/build-catalog.test.ts`
- **Commit:** `3946a3f`

**4. [Rule 3 - verification] reader comment must not look like an import**

- **Found during:** Task 5
- **Issue:** The plan's header says `checked by src/worker/harness`, so `rg src/worker/harness src/adapters` matches a comment. The check is there to prove adapters import only the port.
- **Fix:** The header now says `checked by the pure harness resolver.` There is no import of `src/worker/harness` from `src/adapters`.
- **Files modified:** `src/adapters/harness/fs/read-harness-tree.ts`
- **Commit:** `71c76c5`

### Left unstaged

A concurrent citation cleanup dirtied docs, deleted numbered decision records, and edited comments in many source files. Those edits are not part of this plan and were not staged. `src/worker/ports/harness.ts` and `src/worker/ports/index.ts` were restored to HEAD after that cleanup stripped ADR numbers from their comments, so the spec text stayed. `.planning/workstreams/core/config.json` is still untracked.

## Follow-ups for 01-02

- `src/worker/ports/index.ts` still exports `prompts.ts`. Switch it to `export * from './harness.ts'`.
- Handlers, runtime, workspace rules, worker config, and `src/entrypoints/worker/providers.ts` / `main.ts` do not call the new code. Wire `readHarnessTree` then `buildHarnessCatalog`.
- Trim the four system files before they become the system message. Prompt templates are used as read. They no longer contain `profile_guidance`.
- `layerOf` already lists `harness` instead of `prompts`. Deleting `src/adapters/prompts` does not need another plugin edit for that list.
- Do not stage the unstaged ADR-cleanup diff or `core/config.json`.

## Self-Check: PASSED

- Created files from this plan are on `main` in commits `60a349e`, `8a13508`, `096ddd5`, `3946a3f`, `71c76c5`, and `023767f`.
- `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` exited 0 after Task 6.
- `rg node:fs|yaml` in `src/worker/harness`: no match.
- `rg src/worker/harness` in `src/adapters`: no match.
- `rg profile` in `harness`: no match.
