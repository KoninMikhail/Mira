# Worker contract change

Change a command or result that travels between core and the worker over RabbitMQ. Core and
worker are separate images and roll out separately, so the contract is where a
careless change breaks production.
Reference: [`worker-contract.md`](../../docs/03-reference/worker-contract.md).

```
- [ ] 1. Classify: compatible or breaking
- [ ] 2. Stop gate and design note
- [ ] 3. Change the contract module
- [ ] 4. Update both sides
- [ ] 5. Tests
- [ ] 6. Docs, verify, commit
```

## 1. Classify

Per `worker-contract.md`:

| Change | Kind |
| --- | --- |
| New optional field | compatible: keeps the schema version |
| Rename or remove a field, add a required field, change a meaning | breaking: schema bump; core accepts both versions during the rollout |

When unsure, treat it as breaking.

## 2. Stop gate and design note

A breaking change is a stop-gate item ([`autonomous-task`](../skills/autonomous-task/SKILL.md)
§3) and usually passes the ADR gate. Before code, get a design note from
[`architect`](../agents/architect.md) that states:

- the new shape and the version;
- which side reads it and what an old peer does with it;
- the rollout order of the core and worker images, and how long both versions are accepted;
- whether the change feeds the review idempotency key.

Do not assume a rollout order the docs do not state; put it in the note and get it approved.

## 3. Contract module

Everything lives in `src/contracts/worker/`: `commands.ts`, `results.ts`, `envelope.ts`,
`codec.ts`, validation, `fixtures.ts`. The module imports only itself and `node:*`. Keep codec,
validation, and fixtures in the same commit as the type change.

## 4. Both sides

- Core: builders in `src/core/dispatch/`, result handling in
  `src/core/orchestrator/handle-result.ts`.
- Worker: handlers in `src/worker/handlers/`, runtime in `src/worker/runtime/`.
- Fakes: `src/core/ports/fakes/`, `src/worker/testing/fakes.ts`, `src/core/dispatch/fixtures.ts`.

`npm run typecheck` lists every place that must follow a type change; fix them, do not cast.

## 5. Tests

- Codec round-trip and validation of valid and invalid payloads (`ContractError`) in
  `src/contracts/worker/codec.test.ts`.
- For a breaking change: a test that core still accepts the previous version.
- Golden tests in `src/entrypoints/parity/` for anything in the review result.
- If transport or the ledger changed, note that `test/integration/*` was not run by `npm test`.

## 6. Docs, verify, commit

Update `docs/03-reference/worker-contract.md` (fields, version, validation order). Run
[`verify-change`](../skills/verify-change/SKILL.md). Commit:

- compatible: `feat(contracts): …`;
- breaking: `feat(contracts)!: …` with `BREAKING CHANGE:` and the rollout order in the body.

## Done when

- Both sides compile against the new shape without casts.
- Old-version handling is tested for a breaking change.
- The contract doc and the rollout order are written down.
