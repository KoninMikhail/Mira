---
phase: 03-remove-typed-delivery
plan: "01"
subsystem: core
tags: [typed-delivery, routing, postgres, cleanup]

requires:
  - phase: worker-06-core-bridge
    provides: worker command codec, confirm publish, and the worker_command table
  - phase: 02-remove-execution-logic
    provides: typed-dev-deepseek already deleted
provides:
  - Unwired typed-delivery code is gone from core, adapters, entrypoints, deploy, and the integration test
  - migratePostgres drops typed_delivery_request and its index idempotently
  - Route resolution (resolve, catalog, policy, active policy) stays
affects: [core-phase-4]

tech-stack:
  added: []
  patterns:
    - "Retired Postgres tables are dropped at the end of migratePostgres with DROP INDEX IF EXISTS then DROP TABLE IF EXISTS"

key-files:
  created:
    - src/adapters/store/postgres/schema.test.ts
  modified:
    - src/core/routing/index.ts
    - src/core/routing/routing.test.ts
    - src/adapters/store/postgres/schema.ts
    - src/adapters/store/postgres/command-ledger.test.ts

key-decisions:
  - "src/core/routing/envelope.ts is deleted with the typed path; resolve, catalog, policy-document, and active-policy stay"
  - "The typed_delivery_request drop is appended after the worker_command indexes and is proven by schema.test.ts"
  - "RM-03 is complete. Phase 0 was not marked complete. Worker STATE current_phase was not changed"
  - "Live Postgres was not used; schema.test.ts is the proof"

patterns-established:
  - "Pattern: idempotent retirement of a leftover table at the end of migratePostgres"

requirements-completed: [RM-03]

duration: 14min
completed: 2026-12-16
---

# Phase 3 Plan 01: Remove typed-delivery Summary

**The unwired typed-delivery subsystem is gone from source, tests, and deploy, and migratePostgres drops `typed_delivery_request` after the worker command indexes**

## Performance

- **Duration:** 14 min
- **Started:** 2026-12-16T17:55:00Z
- **Completed:** 2026-12-16T18:08:44Z
- **Tasks:** 6/6 (Task 0 was a precondition check; Task 5 skipped the live database)
- **Files modified:** 4 code files kept and edited or added; the typed trees were deleted

## Accomplishments

- Deleted typed-delivery from core, adapters, entrypoints, deploy, and `test/integration`.
- Removed the routing envelope export. `resolvePinnedRoute`, `validateDeploymentRoutes`, and `ActiveRoutePolicy` stay.
- `migratePostgres` now drops `typed_delivery_one_pending_auto` and `typed_delivery_request` after the `worker_command` indexes.
- RM-03 is complete. Phase 0 stays open. Worker `STATE.md` was not edited.

## Task Commits

Each task was committed atomically. Git order is Task 3, Task 2, Task 1, Task 4 so every commit typechecks.

1. **Task 1: Delete the typed-delivery core and the routing envelope** - `f84cca7` (refactor)
2. **Task 2: Delete the typed adapters** - `f738e62` (refactor)
3. **Task 3: Delete the typed entrypoints, deploy files, and integration test** - `68b5033` (refactor)
4. **Task 4: Drop the typed_delivery_request table in migratePostgres** - `720f8a7` (feat)

**Plan metadata:** this summary commit.

## Files Created/Modified

- `src/core/typed-delivery/**` - deleted
- `src/core/ports/typed-route.ts`, `src/core/domain/typed-envelope.ts`, `src/core/routing/envelope.ts` - deleted
- `src/core/routing/index.ts` - envelope export removed
- `src/core/routing/routing.test.ts` - envelope cases removed; resolve and policy tests kept
- `src/adapters/queue/rabbit/typed-route-broker.ts`, `typed-confirm-publish.ts`, and their tests - deleted
- `src/adapters/store/memory/typed-delivery-ledger.ts` - deleted
- `src/adapters/store/postgres/typed-delivery-ledger.ts`, `typed-delivery-schema.ts` - deleted
- `src/adapters/publisher/gitlab/typed-note-writer.ts` and its test - deleted
- `src/entrypoints/typed-http-admission.ts`, `typed-route-gateway.ts` and its test - deleted
- `deploy/docker-compose.typed-dev.yml`, `docker-compose.typed-integration.yml`, `Dockerfile.typed-integration` - deleted
- `test/integration/typed-delivery.test.ts` - deleted
- `src/adapters/store/postgres/schema.ts` - idempotent DROP INDEX then DROP TABLE
- `src/adapters/store/postgres/schema.test.ts` - fake pool asserts the drop order
- `src/adapters/store/postgres/command-ledger.test.ts` - migration-order tail includes the two DROPs

## Decisions Made

`src/core/routing/*` other than `envelope.ts` stays, including `ActiveRoutePolicy`. `src/config/route-catalog.ts` was not edited.

The drop runs at the end of `migratePostgres`, after `worker_command_deadline`. Index first, then table. Both statements are `IF EXISTS`.

RM-03's acceptance is this removal plus the migration. This plan is the only plan for that requirement, so RM-03 is complete. `REQUIREMENTS.md` has no checkbox; the completion is recorded here and in core `STATE.md`, the same way RM-02 was recorded. The roadmap phase checkbox is unchanged. Phase 0 is not marked complete. Worker `STATE.md` was not edited. There is no `00-01-SUMMARY.md` and no go decision was invented.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Deleted the coupled typed files in an order that typechecks**
- **Found during:** Task 1
- **Issue:** Core typed-delivery tests imported the admission entrypoint and the typed adapters. Deleting only the core tree, or only the adapters, leaves a commit that fails typecheck.
- **Fix:** Commit Task 3 first, including `admission.test.ts`, `publication.test.ts`, and `worker.test.ts`. Then commit the adapters (Task 2). Then commit the remaining core tree and the routing envelope (Task 1). Each of those trees typechecks.
- **Files modified:** the typed entrypoints, deploy files, integration test, and the three core tests in `68b5033`; adapters in `f738e62`; remaining core and envelope in `f84cca7`
- **Verification:** `npm run typecheck`, `npm run lint`, and `npm test` exited 0 before each commit
- **Commit:** `68b5033`, `f738e62`, `f84cca7`

**2. [Rule 3 - Blocking] Kept the ActiveRoutePolicy tests without the envelope helpers**
- **Found during:** Task 1
- **Issue:** Two policy tests called `encodeTypedEnvelope`. The plan says to keep the ActiveRoutePolicy tests and also to delete every test that calls the envelope helpers.
- **Fix:** Removed the envelope calls. The reload test still checks that a rejected reload keeps the last good policy. The later-reload test still checks that an already resolved pin stays `grok` / `grok-4` while a new resolve follows the reloaded policy.
- **Files modified:** `src/core/routing/routing.test.ts`
- **Verification:** routing tests pass inside `npm test`
- **Commit:** `f84cca7`

### Recorded and continued

- `src/entrypoints/typed-dev-deepseek.ts` and `typed-dev-deepseek.test.ts` were already absent (core Phase 2). They were not recreated.
- Task 0's envelope search also matches `src/core/routing/envelope.ts`, because that file defined the helpers. It is not another consumer. It was deleted in Task 1.
- No barrel re-exported the typed adapters or `migrateTypedDelivery`. `package.json` has no typed script and was not edited.
- `rg typed-delivery` in `src` still matches the migration comment in `schema.ts`. That comment is the one the plan asked to append.
- `rg typed_delivery_request` in `src` matches the DROP in `schema.ts`, the assert in `schema.test.ts`, and the migration-order assert in `command-ledger.test.ts`. The third hit is required by Task 4.
- Unrelated dirty files (docs, package manifests, lint scripts, `src/shared/`) were left unstaged.

## Authentication Gates

None.

## Issues Encountered

`npm test` failed once on `src/adapters/llm/cursor/cursor-runner.test.ts` ("abort during a run cancels and closes the agent", `fake.cancels` was 0). The same file passed when run alone, and the full suite passed on the next run. The test was not edited.

Task 5 did not start a Postgres container. No live database was verified. `schema.test.ts` covers the DROP.

## User Setup Required

None - no external service configuration required.

## Test counts

| Point | Tests | Pass | Fail | Skipped |
| --- | ---: | ---: | ---: | ---: |
| Task 0 baseline | 1024 | 1023 | 0 | 1 |
| After Task 3 | 991 | 990 | 0 | 1 |
| After Task 2 | 979 | 978 | 0 | 1 |
| After Task 1 | 974 | 973 | 0 | 1 |
| After Task 4 | 975 | 974 | 0 | 1 |

`npm run typecheck`, `npm run lint`, and `npm test` exited 0 before each commit. `npm run build` (`tsc -p tsconfig.json`) exited 0 after Task 4.

## Acceptance greps

- `rg` for `typed-delivery|typed-route|typed-envelope|TypedRouteBroker|encodeTypedEnvelope|decodeTypedEnvelope|migrateTypedDelivery` under `src`, `test`, and `deploy` matches only the retirement comment in `schema.ts`.
- `rg typed_delivery_request src` matches the DROP in `schema.ts` and the asserts in `schema.test.ts` and `command-ledger.test.ts`.
- `src/core/routing/index.ts` still exports `resolvePinnedRoute`, `validateDeploymentRoutes`, and `ActiveRoutePolicy`.
- `src/entrypoints/main.ts` does not reference the typed path.

## Next Phase Readiness

Plan 03-01 is committed. Phase 4 (images and docs) is the next core phase and still waits on the worker cutover. Phase 0 stays open. The worker cutover blocker is unchanged.

## Self-Check: PASSED

- FOUND: `.planning/workstreams/core/milestones/v1.0-phases/03-remove-typed-delivery/03-01-SUMMARY.md`
- FOUND: `68b5033` `refactor: remove typed-delivery entrypoints, deploy files, and integration test`
- FOUND: `f738e62` `refactor: remove typed-delivery queue, store, and publisher adapters`
- FOUND: `f84cca7` `refactor(core): remove the unwired typed-delivery subsystem and envelope`
- FOUND: `720f8a7` `feat(store): drop the typed_delivery_request table in the Postgres migration`
- FOUND: `src/adapters/store/postgres/schema.test.ts`
- ABSENT: `src/core/typed-delivery`, `src/core/routing/envelope.ts`, `src/entrypoints/typed-http-admission.ts`, `src/entrypoints/typed-dev-deepseek.ts`, `test/integration/typed-delivery.test.ts`

---

*Phase: 03-remove-typed-delivery*
*Completed: 2026-12-16*
