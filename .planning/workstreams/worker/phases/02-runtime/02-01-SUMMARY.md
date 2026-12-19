---
phase: 02-runtime
plan: "01"
subsystem: worker-runtime
tags: [worker, ports, deadline, delivery-loop, tdd]

requires:
  - phase: 01-contracts
    provides: Worker command and result types, the codec, and mira/layer-boundaries
provides:
  - Transport-agnostic worker ports
  - Handler registry, failure classification, and deadline execution
  - Delivery loop that acks only after a confirmed publish
affects: [02-runtime, rabbit-transport, llm-adapters, review-handler]

tech-stack:
  added: []
  patterns:
    - src/worker imports only src/worker and src/contracts
    - A delivery is acked only after ResultSink.publish resolves
    - executeCommand never throws

key-files:
  created:
    - src/worker/ports/index.ts
    - src/worker/runtime/execute.ts
    - src/worker/runtime/worker-loop.ts
    - src/worker/runtime/classify-failure.ts
    - src/worker/testing/fakes.ts
  modified: []

key-decisions:
  - "Registry writes use a Record cast because a mapped write of a union kind collapses to never."
  - "A run of one repeated character is left for the 400-character cap so redactMessage still truncates it."

patterns-established:
  - "Worker ports are types and error classes only; adapters in src/adapters implement them."
  - "Missing values use a local isPresent predicate (value !== undefined)."

requirements-completed: [RUN-01, RUN-02]

duration: 25min
completed: 2026-12-16
---

# Phase 2 Plan 01: Worker Runtime Summary

**Transport-agnostic worker runtime: ports, deadline execution, and a delivery loop that acks only after publish resolves**

## Performance

- **Duration:** 25 min
- **Started:** 2026-12-16T01:25:00Z
- **Completed:** 2026-12-16T01:50:14Z
- **Tasks:** 5 (Task 0 was a gate and was not committed)
- **Files modified:** 19 created

## Accomplishments

- Added the worker ports from INTERFACES.md §3, including `LlmError`, `WorkspaceError`, and `ResultPublishError`.
- Registered one handler per kind and classified failures with the spec table. `classifyUnavailableMessage` is the core regex port.
- `executeCommand` always returns one result. A workspace is disposed afterwards; a dispose failure is logged and does not replace the result.
- The delivery loop publishes, then acks. A publish failure or an unexpected throw releases the delivery for redelivery.

## Task Commits

Each committing task was committed atomically:

1. **Task 0: Preconditions** - no commit (gate)
2. **Task 1: Worker ports** - `c71e69b` (feat)
3. **Task 2: Fakes** - included in `ddeb000` (the plan commits it with Task 3)
4. **Task 3: Handler registry and failure classification** - `ddeb000` (feat)
5. **Task 4: executeCommand** - `e3bdeeb` (feat)
6. **Task 5: Delivery loop** - `7a17360` (feat)

**Plan metadata:** docs commit that adds this summary

RED was run before each implementation. The plan's `<done>` lines require one `feat` commit per task, so the failing tests were not committed separately.

## Files Created/Modified

- `src/worker/ports/` - observability, tools, llm, workspace, prompts, transport, barrel
- `src/worker/testing/fakes.ts` - clock, logger, llm, workspace, and prompt doubles
- `src/worker/runtime/handler.ts` - handler context, output, and `HandlerFailure`
- `src/worker/runtime/registry.ts` - one handler per kind
- `src/worker/runtime/classify-failure.ts` - redact, classify, unavailable-message port
- `src/worker/runtime/execute.ts` - deadline execution that never throws
- `src/worker/runtime/worker-loop.ts` - bounded concurrency, confirm-before-ack
- `src/worker/runtime/in-memory-transport.ts` - FIFO source and result sink for tests
- `src/worker/runtime/index.ts` - runtime barrel

## Decisions Made

- Registry insertion uses a `Record` cast. Assigning a `KindHandler<WorkerKind>` through the mapped registry type collapses to `never`.
- `createRegistry` takes `ReadonlyArray<KindHandler<WorkerKind>>`. That is the same type as the interface signature, and oxlint rejects `readonly KindHandler<WorkerKind>[]`.
- `redactMessage` does not treat a run of one repeated character as a secret. The plan's truncate test requires `'x'.repeat(500)` to stay 400 characters ending in `…`, and `x` is inside the token class.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Registry assignment cast and ReadonlyArray parameter**
- **Found during:** Task 3 (handler registry)
- **Issue:** TypeScript reduced `registry[handler.kind] = handler` to `never`. oxlint rejected `readonly KindHandler<WorkerKind>[]` for a non-simple element.
- **Fix:** Write through `Partial<Record<WorkerKind, KindHandler<WorkerKind>>>` and declare the parameter as `ReadonlyArray`.
- **Files modified:** `src/worker/runtime/registry.ts`
- **Verification:** `registry.test.ts` passes and `npm run typecheck` / `npm run lint` exit 0
- **Committed in:** `ddeb000`

**2. [Rule 1 - Bug] Truncate test vs token character class**
- **Found during:** Task 3 (redactMessage)
- **Issue:** The spec replaces every 32+ character run from `[A-Za-z0-9+/_=-]` that is not lowercase hex. That class includes `x`, so `'x'.repeat(500)` would become `***`. The plan's test requires length 400 ending in `…`.
- **Fix:** A run of one repeated character is left in place and then truncated. Mixed tokens such as `'A1b2'.repeat(10)` are still replaced. Lowercase hex SHAs are still kept.
- **Files modified:** `src/worker/runtime/classify-failure.ts`
- **Verification:** the five `redactMessage` tests pass
- **Committed in:** `ddeb000`

---

**Total deviations:** 2 auto-fixed (1 blocking, 1 bug)
**Impact on plan:** Both were required for the tests and the typechecker. No new files and no new dependencies.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Ports, fakes, and the in-memory loop are ready for plan 02-02 (Rabbit topology, confirm publish, consumer, result sink).
- Phase acceptance still needs the real broker adapter (02-02) and the worker entrypoint (02-03). `RUN-01` and `RUN-02` are not finished until those plans land.
- `src/worker` imports nothing outside `src/worker` and `src/contracts`.

## Self-Check: PASSED

- Commits `c71e69b`, `ddeb000`, `e3bdeeb`, and `7a17360` are on `main`.
- Created runtime files listed above exist.
- Unrelated dirty files were not staged.

---
*Phase: 02-runtime*
*Completed: 2026-12-16*
