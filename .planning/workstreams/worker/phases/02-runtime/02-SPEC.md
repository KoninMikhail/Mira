# Phase 2 spec: worker runtime and Rabbit transport

**Requirements:** RUN-01, RUN-02, RUN-03 · **Depends on:** Phase 1 · **Changes live behavior:** no

## Goal

A worker process that takes commands from its route queue, runs the handler
for the command kind under the command deadline, publishes exactly one
result per delivery, and acks only after the broker confirmed the result.

## Deliverables

1. `src/worker/ports/` — `observability.ts`, `transport.ts`, and the port files
   needed by the runtime signatures: `llm.ts`, `workspace.ts`, `prompts.ts`,
   `tools.ts` (types and error classes only, INTERFACES.md §3), `index.ts`.
2. `src/worker/runtime/` — INTERFACES.md §4: `handler.ts`, `registry.ts`,
   `classify-failure.ts`, `execute.ts`, `worker-loop.ts`,
   `in-memory-transport.ts`, `index.ts`.
3. `src/worker/testing/fakes.ts` — fakes reused by Phases 3–5 (plan 02-01 lists them).
4. `src/adapters/queue/rabbit/` — `worker-topology.ts`, `confirm-publish.ts`,
   `worker-command-consumer.ts`, `worker-result-publisher.ts` (INTERFACES.md §6.1, worker side only).
5. `src/config/worker.ts` — transport subset of INTERFACES.md §7.
6. `src/entrypoints/worker/main.ts` and `src/entrypoints/worker/providers.ts`
   (placeholder providers until Phase 3).
7. A `worker` service in a new compose file `deploy/docker-compose.worker.yml`
   that runs next to the dev stack, plus an integration test against real RabbitMQ.

## Behavior

### Delivery lifecycle (one delivery)

1. Decode. On `ContractError`:
   - if `peekCommandHeader` returns a header → build an `invalid-command`
     result (`invalidCommandResult`) and continue at step 3;
   - else → `reject()` (dead-letter), log `command.rejected` with the error code, done.
2. `execute(command)` → a `WorkerResult`. `executeCommand` never throws.
3. `sink.publish(result)`. On success → `ack()`. On `ResultPublishError` or any
   other throw → log `result.publish_failed`, wait `releaseDelayMs`, `release()`
   (requeue). The broker redelivers; core dedups by `commandId`.

The worker never retries a command itself. Retries are core's job.

### executeCommand steps

1. `now >= deadlineAt` → failed `deadline/timeout`, message `deadline passed before start`, adapter `none/0`, promptRevision `''`.
2. `allowedModels` non-empty and the model not in it → failed `invalid-command/model`, message `model "<model>" is not allowed on this worker`.
3. No handler for the kind → failed `invalid-command/invalid`, message `kind "<kind>" is not enabled on this worker`.
4. Start a deadline timer (`deadlineAt - now` ms) that aborts an `AbortController`.
5. If `handler.needsWorkspace` → `workspaces.open({ target, repo, signal })`.
6. Race `handler.handle(ctx)` against the abort signal. Abort wins → deadline failure.
7. Success → `succeeded` outcome with `output`, `degradations`, `usage`, `promptRevision`, adapter `{ llm.name, llm.version }`.
8. Throw → `classifyError(error, { deadlineExpired })`; adapter `{ llm.name, llm.version }`; promptRevision `''`.
9. `finally`: clear the timer; `workspace.dispose()` (errors logged as `workspace.dispose_failed`, never thrown).
10. Log `command.finished` with `commandId`, `kind`, `attempt`, `status`, `failureClass` (when failed), `durationMs`. Report metrics if provided.

### Failure classification (classifyError)

| Input | class | code |
| --- | --- | --- |
| `deadlineExpired === true` (checked first) | deadline | timeout |
| `HandlerFailure` | its `failure` (message re-redacted) | — |
| `ContractError` | invalid-command | invalid |
| `WorkspaceError` `missing-sha` | stale-input | checkout |
| `WorkspaceError` `aborted` | deadline | timeout |
| `WorkspaceError` `checkout` | transient | checkout |
| `LlmError` `auth` | permanent | auth |
| `LlmError` `model` | permanent | model |
| `LlmError` `network` | transient | network |
| `LlmError` `timeout` | transient | timeout |
| `LlmError` `rate-limit` | transient | rate-limit |
| `LlmError` `output` | transient | output |
| `LlmError` `refused` | permanent | output |
| `LlmError` `truncated` | permanent | output |
| `LlmError` `aborted` | deadline | timeout |
| `LlmError` `internal` | transient | internal |
| other `Error`, `classifyUnavailableMessage(message)` = `auth` | permanent | auth |
| … = `model` | permanent | model |
| … = `network` | transient | network |
| … = `output` | transient | output |
| non-`Error` value | transient | internal (message `String(value)`) |

`classifyUnavailableMessage` is a verbatim port of `classifyUnavailableError`
from `src/core/unavailable-review.ts` (same three regexes, same order, default `output`).

Every failure message goes through `redactMessage`:

- `//user:secret@` → `//***@`;
- `Bearer <token>` → `Bearer ***` (case-insensitive);
- every run of 32+ chars from `[A-Za-z0-9+/_=-]` that is **not** pure lowercase hex → `***`
  (so commit SHAs survive, keys do not);
- longer than 400 chars → first 399 chars + `…`.

### Topology (INTERFACES.md §6.1)

| Object | Name (`prefix` = `mira`) | Type / arguments |
| --- | --- | --- |
| command exchange | `mira.worker.commands` | direct, durable |
| route queue | `mira.worker.route.<route>` | durable, `x-dead-letter-exchange: mira.worker.dlx`; bound to the command exchange with routing key `<route>` |
| dead-letter exchange | `mira.worker.dlx` | fanout, durable |
| dead queue | `mira.worker.dead` | durable; bound to the DLX with routing key `''` |
| result exchange | `mira.worker.results` | direct, durable |
| result queue | `mira.core.results` | durable; bound to the result exchange with routing key `result` |

Both sides assert the full topology idempotently on startup (assert is safe
when the objects already exist with the same arguments).

Publishing: `persistent: true`, `mandatory: true`, `messageId` = `commandId`,
`contentType: 'application/json'`, confirm channel. `publishConfirmed` returns
`unroutable` when the broker returns the message, `failed` when
`waitForConfirms` rejects, `unavailable` when the channel is closed or
`publish` throws, `confirmed` otherwise.

### Consumer

Polling `channel.get(queue, { noAck: false })` every `pollMs` (200) while the
queue is empty, the same model as `src/adapters/queue/rabbit/rabbit-queue.ts`.
The loop limits in-flight deliveries to `concurrency`, so no `prefetch` is needed.

### Shutdown

`SIGTERM`/`SIGINT` abort the loop signal: no new `take`; in-flight commands
finish (bounded by their deadlines); then channels and the connection close
and the process exits 0. A broker connection `close`/`error` event logs
`rabbit.connection_lost`, sets `process.exitCode = 1`, and aborts the loop
(the container restarts; unacked deliveries return to the queue).

### Configuration (Phase 2 subset)

`RABBIT_URL`, `MIRA_QUEUE_PREFIX`, `WORKER_ROUTE`, `WORKER_ID`,
`WORKER_CONCURRENCY`, `WORKER_HEALTH_PORT`, and the forbidden-variable check.
The worker boots with only `RABBIT_URL` and `WORKER_ROUTE` set. In Phase 2
every command gets `invalid-command` ("kind … is not enabled") because the
registry is empty; that is the smoke test.

## Out of scope

- LLM, workspace, prompts implementations (Phase 3–4).
- Core-side publisher/consumer (Phase 6).
- Prometheus endpoint for the worker (the `WorkerMetrics` port exists; the
  entrypoint passes a logger-only implementation in this phase).

## Acceptance

- Unit tests (all with in-memory transport and fakes):
  deadline before start; deadline during run; unknown kind; disallowed model;
  handler success; handler `HandlerFailure`; workspace disposed after a throw;
  undecodable message rejected; invalid command with readable header gets a
  result; publish failure → release → redelivery → one published result;
  shutdown drains in-flight work and stops taking.
- Rabbit adapter unit tests with fake channels (topology calls, confirm statuses).
- Integration test `test/integration/worker-transport.test.ts` against the
  compose RabbitMQ: publish one command to the command exchange, start the
  loop with the real adapters and an echo handler, receive exactly one result
  on `mira.core.results`, original message acked (queue empty).
- `docker compose -f deploy/docker-compose.dev.yml -f deploy/docker-compose.worker.yml up worker`
  starts with only `RABBIT_URL` and `WORKER_ROUTE` and logs `worker.started`.

## Plans

- [x] [02-01](./02-01-PLAN.md) — worker ports, runtime, fakes, unit tests
- [x] [02-02](./02-02-PLAN.md) — Rabbit topology, confirm publish, consumer, result sink
- [x] [02-03](./02-03-PLAN.md) — worker config, entrypoint, compose service, integration test
