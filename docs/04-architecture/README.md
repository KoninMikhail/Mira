# 04 — Architecture

This section describes the **system design** of Mira Review Bot: code layers, data
flows, the review pipeline, triggers, and MR decomposition. The documents reflect
the **current implementation** (webhook and ChatOps, the worker image, publishers).
Phase 0–1 history (the CLI engine, the dry-run publisher) stays in the roadmap.

## Where to start

1. [overview.md](./overview.md) — hexagonal architecture, component map,
   dependency rule, `ROLE` processes, mapping onto `src/` directories.
2. [review-pipeline.md](./review-pipeline.md) — the end-to-end pipeline of one
   `ReviewJob`: idempotency, degradation, publishing, and the state store.
3. [triggers.md](./triggers.md) — how Mira learns about an MR: webhook (hand-made or auto) and ChatOps, and why there is no GitLab CI/CD.
4. [decomposition-context-budget.md](./decomposition-context-budget.md) —
   splitting an MR into `ReviewUnit`s, the context budget, aggregating results.
5. [worker-layer.md](./worker-layer.md) — **target** design: a stateless worker layer
   that executes `review`, `describe`, and `reply` commands from `core` over RabbitMQ and
   calls models through SDK adapters.
6. [presence-and-ci-wait.md](./presence-and-ci-wait.md) — the pre-review ack and
   actually waiting for required CI (manual jobs are ignored).

## Architecture decisions (ADR)

The decision log was cleared on 2026-12-19. The next record is 001. See [adr/README.md](./adr/README.md).

## Related sections

| Topic | Where |
| --- | --- |
| Product and terms | [../01-concepts/overview.md](../01-concepts/overview.md), [../01-concepts/domain-glossary.md](../01-concepts/domain-glossary.md) |
| Roadmap | [../01-concepts/roadmap.md](../01-concepts/roadmap.md) |
| Port contracts and types | [../03-reference/ports.md](../03-reference/ports.md), [../03-reference/domain-types.md](../03-reference/domain-types.md) |
| Finding schema, policy | [../03-reference/finding-schema.md](../03-reference/finding-schema.md), [../03-reference/policy-config.md](../03-reference/policy-config.md) |
| How a review starts | [../02-guides/run-review-poc.md](../02-guides/run-review-poc.md) |
| Deploy, observability, security | [../05-operations/deployment.md](../05-operations/deployment.md), [../05-operations/observability.md](../05-operations/observability.md), [../05-operations/security.md](../05-operations/security.md) |
