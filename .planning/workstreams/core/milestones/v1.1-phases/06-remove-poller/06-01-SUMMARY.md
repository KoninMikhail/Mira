---
phase: 06-remove-poller
plan: "01"
subsystem: runtime
tags: [poller, webhooks, compose, postgres, role]

requires:
  - phase: 05-auto-webhook
    provides: api-role hook reconcile so reviews still start after the poller is gone
provides:
  - ROLE=poller fails at startup with the removal error
  - Poller entrypoint, VcsMrLister, MrSummary, and the handled set are deleted
  - Compose, scripts, and .env.example have no poller service or POLL_INTERVAL_MS
affects: [06-remove-poller]

tech-stack:
  added: []
  patterns:
    - "A removed core role throws a dedicated error beside ROLE=worker"
    - "Every core role requires MIRA_STORE=postgres and opens the worker bridge"

key-files:
  created: []
  modified:
    - src/entrypoints/role.ts
    - src/entrypoints/role.test.ts
    - src/entrypoints/main.ts
    - src/core/ports/index.ts
    - src/adapters/vcs/gitlab/reader.ts
    - deploy/docker-compose.dev.yml
    - deploy/docker-compose.prod.yml
    - .env.example

key-decisions:
  - "ROLE=poller throws a dedicated error; Role is only api | orchestrator"
  - "Every core role requires MIRA_STORE=postgres and always opens the worker bridge"
  - "The handled set is gone; onCiMayChange stays on the pipeline but main no longer passes it"

patterns-established:
  - "Removed roles fail with their own message, not the generic unknown-ROLE error"

requirements-completed: [POLL-01]

duration: 9min
completed: 2026-12-18
---

# Phase 6 Plan 01: Remove the poller Summary

**`ROLE=poller` fails at startup, and the poller entrypoint, MR lister, handled set, compose service, and `POLL_INTERVAL_MS` are gone**

## Performance

- **Duration:** 9 min
- **Started:** 2026-12-18T12:22:19Z
- **Completed:** 2026-12-18T12:31:30Z
- **Tasks:** 3
- **Files modified:** 24

## Accomplishments

- `parseRole('poller')` throws `ROLE=poller was removed: reviews start from webhooks (see MIRA_AUTO_WEBHOOK).` `Role` is `'api' | 'orchestrator'`.
- Deleted `src/entrypoints/poller/`, `VcsMrLister`, `MrSummary`, and `GitLabReader.listOpenMergeRequests`. The orchestrator no longer keeps a `handled` set. `onWaiting` still starts the CI retry timer. `main.ts` does not pass `onCiMayChange`.
- `api` and `orchestrator` both require `MIRA_STORE=postgres` and always open the worker bridge.
- Dev and prod compose no longer define a `poller` service or `POLL_INTERVAL_MS`. Scripts and `.env.example` name only `api` and `orchestrator`.

## Task Commits

Each task was committed atomically:

1. **Task 0: Preconditions** — no commit (checks only)
2. **Task 1: Remove the role and the code** — `e6797f2` (feat)
3. **Task 2: Compose, entrypoint, scripts, env template** — `eba2436` (build)

## Files Created/Modified

- `src/entrypoints/role.ts` — two roles; dedicated `ROLE=poller` error
- `src/entrypoints/role.test.ts` — exact removal message; unknown role expects `api|orchestrator`
- `src/entrypoints/main.ts` — poller block, handled set, and poll helpers removed; postgres required for every role
- `src/core/ports/index.ts` — `MrSummary` and `VcsMrLister` deleted; queue doc says webhook and ChatOps
- `src/adapters/vcs/gitlab/reader.ts` — open-MR list helper deleted; reader implements `VcsReader` only
- `src/entrypoints/poller/` — deleted (`index.ts`, `poller.ts`, `poller.test.ts`, `.gitkeep`)
- `src/core/orchestrator/pipeline.ts`, `src/core/ci/classify.ts`, `src/core/ports/fakes.ts`, `src/adapters/queue/rabbit/dedup.ts`, `src/entrypoints/worker-bridge.ts` — poller wording removed from comments
- `deploy/docker-compose.dev.yml`, `deploy/docker-compose.prod.yml` — poller service and `POLL_INTERVAL_MS` removed
- `deploy/entrypoint.sh`, `deploy/Dockerfile`, `.env.example`, `scripts/app/build.sh`, `scripts/app/gen-secrets.sh`, `scripts/tools/scale-workers.sh`, `scripts/tools/shell.sh`, `scripts/README.md` — role lists no longer mention the poller

## Decisions Made

- `ROLE=poller` is a dedicated error, same shape as `ROLE=worker`. An unknown value still says `(expected api|orchestrator)`.
- The postgres check no longer exempts any core role. The SQLite store adapter stays in the tree for a later cleanup.
- `onCiMayChange` remains an optional pipeline hook because its tests call it. The composition root does not pass it.
- Tests for the role change were written first and seen failing. The plan's done block is one commit, so the failing test and the implementation share `e6797f2`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Unknown-role test matched the empty value**

- **Found during:** Task 1 (Remove the role and the code)
- **Issue:** The first assertion required one space in `Unknown ROLE: (expected api|orchestrator)`. `parseRole(undefined)` interpolates an empty string, so the message has two spaces.
- **Fix:** The undefined case expects `Unknown ROLE:  (expected api|orchestrator)`.
- **Files modified:** `src/entrypoints/role.test.ts`
- **Verification:** `node --test src/entrypoints/role.test.ts` and `npm test` pass
- **Committed in:** `e6797f2` (part of task commit)

### Left for plan 06-02

`deploy/config.example.yml` still has `# discovery.explicit: the pilot repositories the poller watches`. Plan 06-02 deletes that comment with the `discovery` block. This plan did not edit the file, so 06-02 still sees the comment it names. The task 2 search `poller|POLL_INTERVAL` under `deploy` therefore has that one remaining line.

---

**Total deviations:** 1 auto-fixed (Rule 1). 1 file left for 06-02.
**Impact on plan:** The test matches the error string the plan specified. Discovery config stays with 06-02.

## Issues Encountered

- Task 0 asked for one `runHookReconciler` match in `main.ts`. The symbol appears on the import and on one call. The call site is the phase 5 wiring, so execution continued.
- `docker compose -f deploy/docker-compose.dev.yml config --quiet` exits 0 when `LLM_API_KEY`, `LLM_BASE_URL`, and `GITLAB_TOKEN` are set for interpolation. Prod `config --quiet` exits 1 because `deploy/.env` (the compose `env_file`) is absent. Both files parse with the `yaml` package. Services are `postgres`, `rabbitmq`, `api`, `orchestrator`, `worker`.
- `bash -n` is clean for `deploy/entrypoint.sh`, `scripts/app/gen-secrets.sh`, `scripts/app/build.sh`, `scripts/tools/scale-workers.sh`, and `scripts/tools/shell.sh`.
- `roadmap update-plan-progress` reported success and did not change `ROADMAP.md` (`**Plans (3):**` does not match the tool's `**Plans:**` pattern). The phase 6 line was set to `1/3 plans executed` by hand. Links for 05-01..05-04 and 06-01..06-03 stayed in place. `state update-progress` left frontmatter `percent` at 50 after reporting 71%; frontmatter `current_plan` stayed `1` while the body said plan 2 of 3. Both were corrected to match 5/7 plans and plan 2.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Plan 06-02 can delete `discovery`. `main.ts` still builds a default policy with a `discovery` key, and `deploy/config.example.yml` still has the block.
- Plan 06-03 still owns living docs. Historical ADR bodies were not rewritten.
- The SQLite store adapter is still in the tree and is not reachable from a core role.
- `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` passed after the role removal. `npm test` passed again after the deploy edit (1019 pass, 1 skipped).

## Self-Check: PASSED

- FOUND: `.planning/workstreams/core/milestones/v1.1-phases/06-remove-poller/06-01-SUMMARY.md`
- FOUND: `e6797f2` `feat(core)!: remove the poller role`
- FOUND: `eba2436` `build(deploy): drop the poller service and POLL_INTERVAL_MS`
- MISSING: `src/entrypoints/poller`
- FOUND: `src/entrypoints/role.ts` exact `ROLE=poller was removed` message
- FOUND: compose services without `poller`

---
*Phase: 06-remove-poller*
*Completed: 2026-12-18*
