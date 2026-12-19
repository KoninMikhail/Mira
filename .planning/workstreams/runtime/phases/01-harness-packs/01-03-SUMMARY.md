---
phase: 01-harness-packs
plan: "03"
subsystem: deploy
tags: [harness, docker, adr]

requires:
  - phase: 01-harness-packs
    provides: createHarnessCatalog wired in the worker entrypoint and the built-in harness/ tree
provides:
  - Worker image copies harness/ to /app/harness and no longer copies prompts/ or profiles/
  - Dev worker service mounts ./harness so a restart picks up pack edits
  - records that prompts and model settings live in the worker harness
affects: [02-01, worker-image, contract-v2]

tech-stack:
  added: []
  patterns:
    - "The core image stage still copies prompts/ and profiles/ until Phase 2"
    - "A mounted harness replaces the image copy; dev compose bind-mounts ./harness"

key-files:
  created:
    - The decision record was removed when the ADR log was cleared on 2026-12-19.
  modified:
    - deploy/Dockerfile
    - deploy/Dockerfile.dev
    - deploy/docker-compose.dev.yml

key-decisions:
  - "Task 0 accepts the import and the call of createHarnessCatalog as proof that 01-02 is done"

patterns-established:
  - "Worker stage COPY harness ./harness; core stage COPY prompts and COPY profiles stay"

requirements-completed: [HAR-06, DOC-01]

duration: 5min
completed: 2026-12-18
---

# Phase 1 Plan 03: Worker image and Summary

**The worker image ships the built-in harness, dev compose mounts it, and records that prompts and model settings live on the worker.**

## Performance

- **Duration:** 5 min
- **Started:** 2026-12-18T14:26:00Z
- **Completed:** 2026-12-18T14:30:15Z
- **Tasks:** 2 (Task 0 was a gate, no commit)
- **Files modified:** 5

## Accomplishments

- The `worker` stage of `deploy/Dockerfile` copies `harness/` and does not copy `prompts/` or `profiles/`. The `core` stage is unchanged.
- `deploy/Dockerfile.dev` copies `harness/` and still copies `prompts/` and `profiles/` for the core process.
- The dev `worker` service mounts `../harness:/app/harness` instead of `prompts` and `profiles`. Other services are unchanged.
- The decision record was removed when the ADR log was cleared on 2026-12-19.

## Task Commits

1. **Task 1: Images and dev compose** - `3a2df89` (build)
2. **Task 2** - `4600fe3` (docs)

**Plan metadata:** docs commit that adds this summary

## Files Created/Modified

- `deploy/Dockerfile` - worker stage `COPY harness ./harness`
- `deploy/Dockerfile.dev` - `COPY harness ./harness` after `profiles`
- `deploy/docker-compose.dev.yml` - worker volume `../harness:/app/harness`
- The decision record was removed when the ADR log was cleared on 2026-12-19.

## Tests added

None. No application code changed. `npm run typecheck`, `npm run lint`, and `npm test` exited 0 before each task commit (1072 tests, 1071 pass, 1 skipped).

## Deviations from Plan

### Auto-fixed Issues

**1. [Task 0 count] `createHarnessCatalog` matches twice**

- **Found during:** Task 0
- **Issue:** The plan expected one `rg` match for `createHarnessCatalog` in `src/entrypoints/worker/main.ts`.
- **Fix:** None in code. The import (line 23) plus the call (line 60) is the accepted proof that 01-02 is done. `src/adapters/prompts` does not exist. `main.ts` was not edited.
- **Files modified:** none
- **Commit:** none

## Verification notes

- `.dockerignore` has no `harness` entry, so the build context includes the directory.
- Docker was not available for the image check. `docker version` failed because the daemon was not running (`npipe:////./pipe/dockerDesktopLinuxEngine`). Nothing was installed. The worker image was not built, so `/app/harness/default/system` was not listed inside a container.
- `graphify update .` also rewrote `AGENTS.md`, `docs/_ai/README.md`, and `docs/_ai/codebase-map.md`, and created `.agents/`. Those edits were reverted before the task commit and are not in git.

## Follow-ups for 02-01

- Task 0 check 1 still says `createHarnessCatalog` must be one `rg` match. The file has two: the import on line 23 and the call on line 60. That is the wiring from 01-02. Do not collapse them.
- The core image stage and `Dockerfile.dev` still copy `prompts/` and `profiles/`. The dev anchor `x-dev-build` still mounts both. Only the worker stage and the worker compose service moved to `harness/`.
- `02-01` Task 0 also expects `git status --porcelain src test deploy` to be empty and `policy.contextBudget` to have no match under `src/worker`. This plan did not change those trees.

## Self-Check: PASSED

- Task commits on `main`: `3a2df89`, `4600fe3`.
- The decision record was removed when the ADR log was cleared on 2026-12-19.
- `.planning/workstreams/core/config.json` is still untracked.
