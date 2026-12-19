# Phase 3 spec: remove typed-delivery leftovers

**Requirements:** RM-03 · **Depends on:** worker Phase 6 (harvest done — envelope codec ideas, confirm helper, retry rules taken); does **not** wait for the start gate · **Changes live behavior:** no — the typed path is already unwired

## Goal

The unwired typed-delivery subsystem is gone from `core`, adapters, entrypoints,
deploy, and the integration test, and Postgres no longer carries its table. The
route-resolution code that `dispatch` actually uses (`src/config/route-catalog.ts`,
`src/core/routing/resolve.ts`, `catalog.ts`, `policy-document.ts`, `active-policy.ts`)
stays.

## Decisions taken in this spec

- **`src/core/routing/envelope.ts` is deleted.** The roadmap says "keep `src/core/routing/*`", but `envelope.ts`
  (`encodeTypedEnvelope`/`decodeTypedEnvelope`) exists only for the typed envelope and imports `src/core/domain/typed-envelope.ts`.
  After the typed subsystem is removed, its only remaining consumers are the routing barrel export and `routing.test.ts`. It is dead and goes.
  The rest of `src/core/routing/*` stays. See "Deviations" in the final report.
- **`src/core/domain/typed-envelope.ts` is deleted.** Contracts do not import it (worker Phase 1 created its own `src/contracts/worker/envelope.ts`);
  `rg -n "domain/typed-envelope" src` after Task 1 must return nothing.
- **`ActiveRoutePolicy` stays** even though, after removing the typed gateway, only its own tests exercise it. It is generic route-reload infra under
  `src/core/routing/` (the roadmap keeps routing); pruning it is tracked as an open question, not done here.
- **The Postgres DROP is appended to `migratePostgres`**, after the `worker_command` indexes (added by worker Phase 6 plan 06-02), using
  `DROP INDEX IF EXISTS` then `DROP TABLE IF EXISTS` so the migration stays idempotent. `migrateTypedDelivery` and its SQL are deleted with the file.
- **Test fallout is owned here.** The migration-order assertion in `src/adapters/store/postgres/command-ledger.test.ts` (worker 06-02) is extended with the
  two DROP statements; a new `src/adapters/store/postgres/schema.test.ts` proves the DROPs run; `src/core/routing/routing.test.ts` loses its envelope cases.
- **Overlap with Phase 2 is tolerated.** `src/entrypoints/typed-dev-deepseek.ts` and its test may already be deleted by core Phase 2 (they import the
  removed `deepseek-direct.ts`). Every `git rm` here is written to no-op on an already-removed path.

## Removal list

Deleted (with `git rm`):

- `src/core/typed-delivery/` — `admission.test.ts`, `defaults.ts`, `dispatch.ts`, `document-ledger.ts`, `plan.ts`, `publication.ts`, `publication.test.ts`,
  `types.ts`, `worker.ts`, `worker.test.ts`.
- `src/core/ports/typed-route.ts`.
- `src/core/domain/typed-envelope.ts`.
- `src/core/routing/envelope.ts` (and `envelope.test.ts` if present).
- `src/adapters/queue/rabbit/typed-route-broker.ts` (+ test), `typed-confirm-publish.ts` (+ test).
- `src/adapters/store/memory/typed-delivery-ledger.ts`.
- `src/adapters/store/postgres/typed-delivery-ledger.ts`, `typed-delivery-schema.ts`.
- `src/adapters/publisher/gitlab/typed-note-writer.ts` (+ test).
- `src/entrypoints/typed-http-admission.ts`, `typed-route-gateway.ts` (+ test), `typed-dev-deepseek.ts` (+ test, if not already removed in Phase 2).
- `deploy/docker-compose.typed-dev.yml`, `deploy/docker-compose.typed-integration.yml`, `deploy/Dockerfile.typed-integration`.
- `test/integration/typed-delivery.test.ts`.

Edited (file kept):

- `src/core/routing/index.ts` — remove the `export { decodeTypedEnvelope, encodeTypedEnvelope } from './envelope.ts';` line.
- `src/core/routing/routing.test.ts` — remove the envelope/`TYPED_JOB_SCHEMA_VERSION` imports and cases; keep resolve, validate, and ActiveRoutePolicy cases.
- `src/adapters/store/postgres/schema.ts` — append the DROP statements to `migratePostgres`.
- `src/adapters/store/postgres/command-ledger.test.ts` — extend the migration-order assertion with the two DROPs.
- `src/adapters/store/postgres/index.ts` — stop exporting `migrateTypedDelivery` (and any typed ledger) if it did.

Added:

- `src/adapters/store/postgres/schema.test.ts` — a fake-pool test that `migratePostgres` issues the DROP INDEX / DROP TABLE for `typed_delivery_request`.

## Out of scope

- `src/core/routing/*` other than `envelope.ts` (kept for dispatch).
- `src/config/route-catalog.ts` (kept; used by dispatch).
- Pruning `ActiveRoutePolicy` (open question).
- Image/doc changes (Phase 4).

## Acceptance

- `rg -n "typed-delivery|typed-route|typed-envelope|TypedRouteBroker|typed_delivery_request|encodeTypedEnvelope|decodeTypedEnvelope|migrateTypedDelivery" src test deploy`
  → matches only in `.planning/` and historical docs (and the single `DROP ... typed_delivery_request` line in `schema.ts`).
- `migratePostgres` drops `typed_delivery_request` and its index idempotently; `schema.test.ts` and `command-ledger.test.ts` pass.
- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` all exit 0.

## Plans

- [x] [03-01](./03-01-PLAN.md) — delete the typed-delivery subsystem (core, adapters, entrypoints, deploy, integration test) and add the Postgres drop migration
