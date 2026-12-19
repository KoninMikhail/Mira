---
phase: 02-runtime
plan: "03"
subsystem: worker-entrypoint
tags: [worker, config, health, rabbitmq, docker, integration-test, tdd]

requires:
  - phase: 02-runtime
    provides: RabbitCommandSource, RabbitResultSink, and assertWorkerTopology from plan 02-02
provides:
  - Worker transport config that boots from RABBIT_URL and WORKER_ROUTE and refuses core secrets
  - Worker process entrypoint with an optional /healthz server
  - worker-v2 compose service and a skipped-by-default Rabbit integration test
affects: [03-llm-workspace, worker-entrypoint]

tech-stack:
  added: []
  patterns:
    - The worker entrypoint may import adapters and the worker runtime, and must not import src/core
    - loadWorkerConfig reads an explicit env object and omits healthPort when the port is unset

key-files:
  created:
    - src/config/worker.ts
    - src/entrypoints/worker/main.ts
    - src/entrypoints/worker/health.ts
    - src/entrypoints/worker/providers.ts
    - deploy/docker-compose.worker.yml
    - test/integration/worker-transport.test.ts
  modified: []

key-decisions:
  - "Phase 2 exports WorkerTransportConfig. Plan 03-05 extends the same field names to the full WorkerConfig."

patterns-established:
  - "Missing env values use isPresent (value !== undefined). Optional fields are omitted, not set to undefined."
  - "The worker compose service is worker-v2 and receives no env file, so DATABASE_URL, GITLAB_TOKEN, and LLM_API_KEY stay out of the process."

requirements-completed: [RUN-03]

duration: 22min
completed: 2026-12-16
---

# Phase 2 Plan 03: Worker Entrypoint Summary

**A worker process that boots from RabbitMQ settings, serves optional health, and proves one command becomes one result**

## Performance

- **Duration:** 22 min
- **Started:** 2026-12-16T02:07:00Z
- **Completed:** 2026-12-16T02:29:22Z
- **Tasks:** 5 (Task 0 was a gate and was not committed)
- **Files modified:** 10 (9 created, 1 placeholder removed)

## Accomplishments

- `loadWorkerConfig` accepts only `RABBIT_URL` and `WORKER_ROUTE`, applies the documented defaults, and throws `WorkerConfigError` for a forbidden or malformed variable.
- `src/entrypoints/worker/main.ts` asserts the worker topology, runs the delivery loop, and logs `worker.started`, `worker.stopping`, and `worker.stopped`.
- `GET /healthz` returns `ok` or `unhealthy` when `WORKER_HEALTH_PORT` is set.
- `worker-v2` starts beside the dev stack with no `.env` file. The integration test publishes one describe command and reads one succeeded result.

## Task Commits

Each committing task was committed atomically:

1. **Task 0: Preconditions** - no commit (gate). The tracked `.gitkeep` was accepted and removed in the entrypoint commit.
2. **Task 1: loadWorkerConfig** - `b629b10` (feat)
3. **Task 2: Health endpoint** - included in `bc9da6b` (the plan commits it with Task 3)
4. **Task 3: Worker entrypoint** - `bc9da6b` (feat)
5. **Task 4: Compose and integration test** - `55ed78f` (feat)

**Plan metadata:** docs commit that adds this summary

RED was run before Tasks 1 and 2 (missing module). The plan's `<done>` lines require one `feat` commit per task group, so the failing tests were not committed separately.

## Files Created/Modified

- `src/config/worker.ts` - transport config and forbidden-env check
- `src/config/worker.test.ts` - defaults, formats, and forbidden variables
- `src/entrypoints/worker/health.ts` - `/healthz` on `0.0.0.0`
- `src/entrypoints/worker/health.test.ts` - 200, 503, 404, and close
- `src/entrypoints/worker/providers.ts` - Phase 2 stand-ins for LLM, workspace, and prompts
- `src/entrypoints/worker/main.ts` - process wiring and shutdown
- `deploy/docker-compose.worker.yml` - `worker-v2` override
- `test/integration/worker-transport.test.ts` - real broker round trip, skipped without `WORKER_IT_AMQP_URL`
- `src/entrypoints/worker/.gitkeep` - removed in `bc9da6b`

## Decisions Made

Phase 2 keeps the return type `WorkerTransportConfig` so plan 03-05 can add provider fields without renaming the ones already shipped.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] oxlint curly rejected a braced for-of**
- **Found during:** Task 1
- **Issue:** A `for-of` with one statement must not use braces.
- **Fix:** Dropped the braces around the concurrency assertion.
- **Files modified:** `src/config/worker.test.ts`
- **Verification:** `npm run lint` exits 0
- **Committed in:** `b629b10`

**2. [Rule 3 - Blocking] `return;` in the empty prompt catalog**
- **Found during:** Task 3
- **Issue:** `no-useless-return` rejects `return;` and `no-useless-undefined` rejects `return undefined`.
- **Fix:** `profileGuidance` has an empty body, which returns `undefined`.
- **Files modified:** `src/entrypoints/worker/providers.ts`
- **Verification:** `npm run typecheck` and `npm run lint` exit 0
- **Committed in:** `bc9da6b`

### Orchestrator waiver

Task 0 expected `src/entrypoints/worker` to be absent. It existed only as `.gitkeep`. The orchestrator accepted that check. The placeholder was deleted in `bc9da6b` when the entrypoint files were added.

---

**Total deviations:** 2 auto-fixed (lint), 1 accepted precondition
**Impact on plan:** Lint fixes do not change behavior. The entrypoint directory was a placeholder, not an implementation.

## Known Stubs

Phase 2 ships these on purpose. Plan 03-05 and the handler plans replace them.

- `src/entrypoints/worker/providers.ts` - `disabledLlm`, `disabledWorkspaces`, and `emptyPrompts` reject or return nothing until a real provider is wired.
- `src/entrypoints/worker/main.ts` - `createRegistry([])` and `kinds: []` because no handler is registered in this phase.

## Issues Encountered

Stopping `worker-v2` logs `rabbit.connection_lost` between `worker.stopping` and `worker.stopped`. The close listener treats every connection `close` as a lost broker, including the close this process starts. `worker.stopping` and `worker.stopped` are still present, and the integration test passed.

## User Setup Required

Docker Desktop and the dev RabbitMQ service. The integration test runs only when `WORKER_IT_AMQP_URL` is set.

## Next Phase Readiness

- Phase 2 plans 02-01, 02-02, and 02-03 are complete.
- Plan 03-01 can start from `src/entrypoints/worker/main.ts` (`worker.started`).
- The worker still has no LLM, workspace, or prompt catalog. Every real command in this phase is `invalid-command` unless a test registers a handler.

## Test Count

13 unit tests added (533 → 546). The broker test is outside `npm test` and passed once against RabbitMQ (1 passed, 0 skipped). `npm run typecheck`, `npm run lint`, and `npm test` exited 0 before each committing task.

## Verification

- Integration test: `one command yields one result and an empty route queue` passed in 251 ms.
- `worker-v2` log after start: `msg":"worker.started"`.
- After `stop worker-v2`: `msg":"worker.stopping"` and `msg":"worker.stopped"`.

## Self-Check: PASSED

- Commits `b629b10`, `bc9da6b`, and `55ed78f` are on `main`.
- Created files listed above exist.
- Unrelated dirty files were not staged.

---
*Phase: 02-runtime*
*Completed: 2026-12-16*
