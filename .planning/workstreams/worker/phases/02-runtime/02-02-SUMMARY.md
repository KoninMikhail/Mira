---
phase: 02-runtime
plan: "02"
subsystem: rabbit-transport
tags: [rabbitmq, topology, confirms, command-source, result-sink, tdd]

requires:
  - phase: 02-runtime
    provides: CommandSource, ResultSink, and ResultPublishError from plan 02-01
provides:
  - Worker RabbitMQ topology (commands, results, dead-letter, per-route queues)
  - Exchange confirm publish with confirmed, unroutable, failed, and unavailable
  - RabbitCommandSource and RabbitResultSink behind the worker ports
affects: [02-runtime, worker-entrypoint, core-bridge]

tech-stack:
  added: []
  patterns:
    - Worker adapters implement CommandSource and ResultSink and do not import src/worker outside ports
    - One confirm channel serializes publishes so a basic.return stays attributable

key-files:
  created:
    - src/adapters/queue/rabbit/worker-topology.ts
    - src/adapters/queue/rabbit/confirm-publish.ts
    - src/adapters/queue/rabbit/worker-command-consumer.ts
    - src/adapters/queue/rabbit/worker-result-publisher.ts
  modified:
    - src/adapters/queue/rabbit/index.ts

key-decisions:
  - "Followed INTERFACES.md §6.1. No signature or topology change."

patterns-established:
  - "publishConfirmed is the exchange port of publishMandatory. The body is already a Buffer and mandatory is always true."
  - "RabbitResultSink keeps a promise chain so one failed publish does not stall the next."

requirements-completed: [RUN-02]

duration: 12min
completed: 2026-12-16
---

# Phase 2 Plan 02: Rabbit Worker Transport Summary

**Worker RabbitMQ topology, exchange confirms, a polling command source, and a serialized result sink**

## Performance

- **Duration:** 12 min
- **Started:** 2026-12-16T01:51:00Z
- **Completed:** 2026-12-16T02:03:20Z
- **Tasks:** 4 (Task 0 was a gate and was not committed)
- **Files modified:** 9 (8 created, 1 barrel updated)

## Accomplishments

- `assertWorkerTopology` declares the dead-letter exchange, command and result exchanges, `mira.core.results`, and one durable route queue per route with `x-dead-letter-exchange`.
- `publishConfirmed` returns `confirmed`, `unroutable`, `failed`, or `unavailable` and always removes the `return` listener.
- `RabbitCommandSource` polls with `noAck: false` and never settles by itself. `ack`, `reject`, and `release` map to `ack`, `nack(requeue=false)`, and `nack(requeue=true)`.
- `RabbitResultSink.publish` resolves only after a broker confirm and throws `ResultPublishError` otherwise. Publishes on one channel are serialized.

## Task Commits

Each committing task was committed atomically:

1. **Task 0: Preconditions** - no commit (gate)
2. **Task 1: Topology** - included in `e9818f8` (the plan commits it with Task 2)
3. **Task 2: publishConfirmed** - `e9818f8` (feat)
4. **Task 3: RabbitCommandSource** - included in `8a2f728` (the plan commits it with Task 4)
5. **Task 4: RabbitResultSink** - `8a2f728` (feat)

**Plan metadata:** docs commit that adds this summary

RED was run before each implementation (missing module). The plan's `<done>` lines require one `feat` commit per pair, so the failing tests were not committed separately.

## Files Created/Modified

- `src/adapters/queue/rabbit/worker-topology.ts` - names and idempotent assert for the worker topology
- `src/adapters/queue/rabbit/worker-topology.test.ts` - name check, declare order, invalid route
- `src/adapters/queue/rabbit/confirm-publish.ts` - exchange confirm publish
- `src/adapters/queue/rabbit/confirm-publish.test.ts` - confirmed, drain, return, nack, closed channel
- `src/adapters/queue/rabbit/worker-command-consumer.ts` - polling `CommandSource`
- `src/adapters/queue/rabbit/worker-command-consumer.test.ts` - take, settle, poll, abort, get failure, close
- `src/adapters/queue/rabbit/worker-result-publisher.ts` - serialized `ResultSink`
- `src/adapters/queue/rabbit/worker-result-publisher.test.ts` - encode, confirm errors, validation, serialization, close
- `src/adapters/queue/rabbit/index.ts` - exports the new public names and channel types

## Decisions Made

None - followed the plan and INTERFACES.md §6.1.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Route loop braces rejected by oxlint curly**
- **Found during:** Task 1 (Topology)
- **Issue:** A `for-of` whose body is a single `if` must not use braces.
- **Fix:** Dropped the braces around the route-name check. Behavior is unchanged.
- **Files modified:** `src/adapters/queue/rabbit/worker-topology.ts`
- **Verification:** `npm run lint` exits 0 and the invalid-route test still throws before any channel call
- **Committed in:** `e9818f8`

**2. [Rule 3 - Blocking] Explicit `undefined` in the publish chain**
- **Found during:** Task 4 (RabbitResultSink)
- **Issue:** `unicorn/no-useless-undefined` rejects `() => undefined`.
- **Fix:** The chain swallow uses `() => {}`, the same form as `RabbitQueue`'s exclusive chain.
- **Files modified:** `src/adapters/queue/rabbit/worker-result-publisher.ts`
- **Verification:** the serialization test still waits for the first confirm, and `npm run lint` exits 0
- **Committed in:** `8a2f728`

---

**Total deviations:** 2 auto-fixed (2 blocking lint)
**Impact on plan:** Both were required for `npm run lint`. No new files, no new behavior, no new dependencies.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- The worker side of the broker is ready for plan 02-03 (config, entrypoint, compose, integration test).
- `src/adapters/queue` does not import `src/worker/runtime`. Adapters import `src/worker/ports` and `src/contracts`.
- Core-side command publish and result consume stay in Phase 6.
- `RUN-02` still needs the process entrypoint in 02-03. This plan supplies the topology, the confirm statuses, and the port adapters the loop already calls.

## Test Count

21 tests added (512 → 533). `npm run typecheck`, `npm run lint`, and `npm test` exited 0 before each committing task.

## Follow-ups

- Plan 02-03 wires `RabbitCommandSource` and `RabbitResultSink` into the worker entrypoint and runs the compose integration test.

## Self-Check: PASSED

- Commits `e9818f8` and `8a2f728` are on `main`.
- Created adapter files listed above exist.
- Unrelated dirty files were not staged.

---
*Phase: 02-runtime*
*Completed: 2026-12-16*
