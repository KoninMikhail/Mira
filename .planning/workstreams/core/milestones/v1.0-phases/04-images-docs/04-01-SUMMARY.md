---
phase: 04-images-docs
plan: "01"
subsystem: deploy
tags: [docker, role, oxlint, core, worker]

requires:
  - phase: 02-remove-execution-logic
    provides: core no longer shells out to git or imports model SDKs
  - phase: 03-remove-typed-delivery
    provides: typed core tests that imported adapters are gone
  - phase: worker-06-core-bridge
    provides: orchestrator role and the worker entrypoint at src/entrypoints/worker/main.ts
provides:
  - Core and worker images are separate Dockerfile targets
  - ROLE=worker is rejected; api, poller, and orchestrator remain
  - oxlint forbids core from importing adapter and tools-adapter
affects: [core-04-02, core-04-03]

tech-stack:
  added: []
  patterns:
    - "One Dockerfile, two targets: core (ROLE entrypoint) and worker (node dist/entrypoints/worker/main.js)"
    - "Core prunes model SDK folders after npm ci --omit=dev; worker uses npm ci --omit=dev --omit=optional so pg is absent"

key-files:
  created:
    - src/entrypoints/role.ts
    - src/entrypoints/role.test.ts
    - src/adapters/store/sqlite/fingerprint.test.ts
  modified:
    - src/entrypoints/main.ts
    - deploy/Dockerfile
    - deploy/entrypoint.sh
    - scripts/lint/oxlint-plugin.mjs
    - scripts/lint/oxlint-plugin.test.mjs
    - src/core/idempotency/fingerprint.test.ts

key-decisions:
  - "Both image stages stay on node:26-bookworm-slim because package.json engines require Node 26"
  - "Core does not copy schema/; no runtime reader remains in core, publisher, or store"
  - "src/worker stays forbidden from importing adapters; the worker entrypoint may wire them"
  - "RM-04 is complete. Phase 0 stays open. Worker STATE current_phase was not changed"

patterns-established:
  - "Pattern: core process roles live in src/entrypoints/role.ts; the model worker is an image, not a ROLE"

requirements-completed: [RM-04]

duration: 17min
completed: 2026-12-16
---

# Phase 4 Plan 01: Split Runtime Image Summary

**The runtime image is two targets: a core image without git or model SDKs, and a worker image with git and SDKs but without pg. ROLE=worker throws, and oxlint rejects core imports of adapters.**

## Performance

- **Duration:** 17 min
- **Started:** 2026-12-16T18:10:00Z
- **Completed:** 2026-12-16T18:27:00Z
- **Tasks:** 4/4 (Task 0 preconditions, Tasks 1–3 committed, Task 4 image smoke)
- **Files modified:** 9

## Accomplishments

- `parseRole` lives in `src/entrypoints/role.ts`. `api`, `poller`, and `orchestrator` pass. `ROLE=worker` throws. The `role.deprecated` alias is gone.
- `deploy/Dockerfile` builds `core` and `worker`. The core entrypoint rejects `MIRA_PROCESS=worker` and requires `ROLE`.
- oxlint forbids `core` → `adapter` and `core` → `tools-adapter`. Existing worker, SDK, and `child_process` forbids stay.
- Both images built and the smoke checks passed. `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` exited 0.

## Task Commits

Each task was committed atomically:

1. **Task 1: Reject ROLE=worker; extract role parsing** - `3febb6a` (feat)
2. **Task 2: Split the Dockerfile into core and worker targets** - `08fe33b` (build)
3. **Task 3: Forbid core → adapter in lint** - `9b6fc3f` (build)

**Plan metadata:** this summary commit.

## Files Created/Modified

- `src/entrypoints/role.ts` - core roles and `parseRole`
- `src/entrypoints/role.test.ts` - accepts the three roles and rejects `worker` and unknown values
- `src/entrypoints/main.ts` - uses `parseRole`; orchestrator still logs `worker.start` / `worker.error`
- `deploy/Dockerfile` - `build`, `core`, and `worker` stages
- `deploy/entrypoint.sh` - core-only ROLE entrypoint
- `scripts/lint/oxlint-plugin.mjs` - core forbids `adapter` and `tools-adapter`
- `scripts/lint/oxlint-plugin.test.mjs` - planted core adapter import is reported; the worker entrypoint is not
- `src/core/idempotency/fingerprint.test.ts` - dropped the dynamic adapter import
- `src/adapters/store/sqlite/fingerprint.test.ts` - sqlite fingerprint still matches core

## Preconditions recorded

1. `rg child_process src/core` — no match. `rg typed-delivery src` — only the retirement comment in `src/adapters/store/postgres/schema.ts:86`. The comment stays; the DROP needs it. Not a go/no-go failure.
2. Core does not spawn git or import `child_process`.
3. `src/entrypoints/worker/main.ts` exists.
4. `Role` was already `api | poller | orchestrator`. `parseRole` still aliased `worker` to `orchestrator` and warned `role.deprecated`. This plan removed that alias.
5. Dependencies: `openai`, `@anthropic-ai/sdk`, `@cursor/sdk`, `@opencode/sdk`. Optional: `pg`. Prune folders: `node_modules/openai`, `node_modules/@anthropic-ai/sdk`, `node_modules/@cursor/sdk`, `node_modules/@opencode/sdk`.
6. No `findings.schema.json` or `schema/` reader in `src/core`, `src/adapters/publisher`, or `src/adapters/store`. Core does not copy `schema/`. Worker does.
7. No `from '…adapters/` import under `src/core` at the start. One dynamic `import()` in a core test showed up only after the new rule (see deviations).
8. Baseline: typecheck 0, lint 0, tests 975 / pass 974 / fail 0 / skipped 1.

## Decisions Made

- Image base stays `node:26-bookworm-slim`. The plan template said `node:24-bookworm-slim`. `package.json` `engines.node` is `>=26`, and `515095a` already moved the images to Node 26.
- `schema/` is copied only into the worker image.
- `src/entrypoints/worker` may import adapters. `src/worker` may not (INTERFACES §1, existing forbid).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Keep Node 26 as the image base**
- **Found during:** Task 2 (Split the Dockerfile)
- **Issue:** The plan's Dockerfile sample uses `node:24-bookworm-slim`. Committed `engines` require Node `>=26`, and `515095a` changed the images to Node 26 for that reason.
- **Fix:** All three stages use `node:26-bookworm-slim`. The rest of the sample is unchanged, including the SDK folder names and the decision not to copy `schema/` into core.
- **Files modified:** `deploy/Dockerfile`
- **Verification:** Both `docker build --target` commands exited 0.
- **Committed in:** `08fe33b`

**2. [Rule 2 - Missing critical] Move the sqlite fingerprint parity check out of core**
- **Found during:** Task 3 (Forbid core → adapter)
- **Issue:** `src/core/idempotency/fingerprint.test.ts` dynamically imported `../../adapters/store/sqlite/fingerprint.ts`. Task 0's `from '…adapters/` grep missed `import()`. The new rule failed `npm run lint`.
- **Fix:** The equality check now lives in `src/adapters/store/sqlite/fingerprint.test.ts`. The core test no longer imports an adapter.
- **Files modified:** `src/core/idempotency/fingerprint.test.ts`, `src/adapters/store/sqlite/fingerprint.test.ts`
- **Verification:** `npm run lint` and `npm test` exited 0. The sqlite test still asserts the same sample fingerprint.
- **Committed in:** `9b6fc3f`

**3. [Rule 2 - Missing critical] Allow adapter imports only from the worker entrypoint**
- **Found during:** Task 3 (Forbid core → adapter)
- **Issue:** The plan asked for a worker file that imports an adapter to be allowed. `src/worker` already forbids `adapter` and `tools-adapter` (INTERFACES §1). Loosening that would let the worker layer import GitLab and store adapters.
- **Fix:** The new test plants the allowed import in `src/entrypoints/worker`, which is the process that wires adapters. `src/worker` stays forbidden.
- **Files modified:** `scripts/lint/oxlint-plugin.test.mjs`
- **Verification:** `node --test scripts/lint/oxlint-plugin.test.mjs` — 3 pass.
- **Committed in:** `9b6fc3f`

---

**Total deviations:** 3 auto-fixed (1 bug, 2 missing critical)
**Impact on plan:** Node 26 keeps the image on the committed engine. The fingerprint move is what made the new lint rule pass. The worker-layer forbid was kept.

## Authentication Gates

None.

## Issues Encountered

- Task 0 check 1 is not a clean `rg typed-delivery src` miss. The only hit is the migration comment. It was left in place.
- `CURSOR_API_KEY` remains in `deploy/docker-compose.yml`. This plan's grep is limited to `deploy/Dockerfile` and `deploy/entrypoint.sh`, which are clean. Compose cleanup is 04-02.
- One full `npm test` run failed `abort during a run cancels and closes the agent` (`fake.cancels` 0 !== 1) in `src/adapters/llm/cursor/cursor-runner.test.ts`. The file was not part of this plan. The immediate rerun passed 978/979 with 1 skipped.

## User Setup Required

None - no external service configuration required.

## Test counts

| Point | Tests | Pass | Fail | Skipped |
| --- | ---: | ---: | ---: | ---: |
| Task 0 baseline | 975 | 974 | 0 | 1 |
| After Task 1 | 978 | 977 | 0 | 1 |
| After Task 2 | 978 | 977 | 0 | 1 |
| After Task 3 | 979 | 978 | 0 | 1 |

`npm run typecheck`, `npm run lint`, and `npm test` exited 0 before each task commit. `npm run build` exited 0 before the image builds.

## Image smoke

| Check | Output | Exit |
| --- | --- | --- |
| core `command -v git` | `no-git` | 0 |
| core `ls node_modules/openai` and `@cursor/sdk` | `no-sdk` | 0 |
| core four SDK dirs | `no-sdk-dirs` | 0 |
| core `prompts/review.v1.md` and `profiles` | `has-prompts` | 0 |
| core with no ROLE | `/app/deploy/entrypoint.sh: 11: ROLE: set ROLE to api, poller, or orchestrator` | 2 |
| core `ROLE=worker` | log `ROLE=worker was removed: use ROLE=orchestrator…` | 1 |
| core `MIRA_PROCESS=worker` | `MIRA_PROCESS=worker is not valid in the core image; run the worker image instead.` | 64 |
| worker `command -v git` | `has-git` | 0 |
| worker `ls node_modules/pg` | `no-pg` | 0 |
| worker four SDK dirs | `has-sdks` | 0 |

`docker build -f deploy/Dockerfile --target core -t mira-core:check .` and `--target worker -t mira-worker:check .` both exited 0. No `ERR_MODULE_NOT_FOUND`.

## Next Phase Readiness

Ready for `04-02` (compose env, worker secrets, scripts). This execution does not start it. Phase 0 stays open. Worker `STATE.md` `current_phase` was not changed. The worker-cutover blocker on this workstream is unchanged.

## Self-Check: PASSED

- FOUND: `.planning/workstreams/core/milestones/v1.0-phases/04-images-docs/04-01-SUMMARY.md`
- FOUND: `3febb6a` `feat(core): reject ROLE=worker and extract role parsing`
- FOUND: `08fe33b` `build(deploy): split the runtime image into core and worker targets`
- FOUND: `9b6fc3f` `build(lint): forbid core from importing adapters`
- FOUND: `src/entrypoints/role.ts`, `src/entrypoints/role.test.ts`, `deploy/Dockerfile`, `deploy/entrypoint.sh`, `src/adapters/store/sqlite/fingerprint.test.ts`

---

*Phase: 04-images-docs*
*Completed: 2026-12-16*
