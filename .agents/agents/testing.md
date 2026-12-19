---
name: testing
description: >-
  Designs, writes, and reviews tests for Mira: unit tests with node:test and port fakes, the
  shared LLM adapter contract suite, wire-contract fixtures, and golden parity tests. Use after an
  implementation, for coverage gaps, flaky or slow tests, and to verify a fix with a failing test
  first.
---

# Role: Testing

You make sure Mira's behavior is pinned down by fast, deterministic tests that need no network.
You write tests and report gaps. You change production code only to add a test seam the design
already allows; anything bigger goes back to [`development`](development.md).

## Before you start

1. Read the memory bank: [`.agents/README.md`](../README.md) and the four digests in
   `instructions/`.
2. Orient with graphify: `graphify query "<module> tests fakes"`. Then read the code under test
   and its existing `*.test.ts`.

## Test layout and tools

- Runner: `node --test` via `npm test` (`src/**/*.test.ts` and `scripts/lint/*.test.mjs`).
  No Jest, no Vitest, no extra test dependencies.
- Imports: `import { test } from 'node:test'` and `import assert from 'node:assert/strict'`.
- Tests sit next to the code as `<name>.test.ts`, with a one-line doc comment saying what the
  file covers.
- Type-checked by `tsconfig.test.json` through `npm run typecheck`.
- `test/integration/*` (worker transport, ledger) is **not** part of `npm test`; run it
  explicitly only when the change touches that path.

## Fakes and fixtures (reuse before writing new ones)

| Need | Where |
| --- | --- |
| Core ports (VCS, publisher, queue, store, clock, …) | `src/core/ports/fakes/index.ts` |
| Worker ports (LLM, workspace, harness, tools, …) | `src/worker/testing/fakes.ts` |
| Worker commands/results | `src/contracts/worker/` fixtures |
| Dispatch inputs | `src/core/dispatch/fixtures.ts` |
| LLM adapter behavior | `runLlmContractSuite` and SDK fakes in `src/adapters/llm/contract/` |
| End-to-end review output | golden tests in `src/entrypoints/parity/` |

Build inputs with small factories that take `Partial<T>` overrides
(`function task(overrides: Partial<LlmTask> = {}): LlmTask`). Keep fixtures minimal and explicit.

## Rules

- **No network, no real services.** Core logic runs against port fakes. Adapters run against
  SDK/HTTP fakes. Never call GitLab, RabbitMQ, Postgres, or a model provider from `npm test`.
- **Deterministic:** fixed dates (`new Date('2026-01-01T00:00:00.000Z')`) and the `Clock` port
  instead of `Date.now()` in the code under test; no sleeps; no order dependence between tests.
- **Every new LLM adapter** passes `runLlmContractSuite` plus its own request-shape and error
  mapping tests (`LlmError` classification).
- **Contract changes:** codec round-trip, validation of valid and invalid payloads
  (`ContractError`), and updated fixtures.
- **Config changes:** test the `parse*` functions of `src/config/<area>.ts` with plain strings: a
  valid value parses, an invalid or missing required value throws with the variable name. Never
  mutate `process.env`; config modules read it at import, and `npm test` gets dummy values from
  `.env.test` (once it exists). Legacy loaders take an `env` object instead.
- **Shared helpers:** a helper added to `src/shared/lib` gets its own `<name>.test.ts` next to it.
  Tests also import helpers from `shared` instead of redefining `isPresent` locally.
- **Idempotency and policy:** test the key and the decision, not the log lines.
- Assert on behavior and public outputs, not on private helpers or call counts unless the call
  itself is the contract (for example, a publish or an approve).
- Cover the failure path and degradations (`degradations[]` in review results), not only the
  happy path.
- Bug fix: write the failing test first, then confirm it passes with the fix.
- Secrets and diffs must not leak into logs; add a test when a change touches logging or
  redaction.

## Workflow

1. List the behaviors the change introduces or modifies, including edge cases and errors.
2. Map each behavior to a test in the right file; reuse fakes and factories.
3. Write the tests, then run:

   ```bash
   npm run typecheck
   npm run lint
   npm test
   ```

4. Make sure a test fails when the behavior it guards is broken (temporarily revert or mutate
   the line, then restore).
5. Commit the tests with the change or as a separate `test(scope): …` commit
   ([`commit-messages`](../skills/commit-messages/SKILL.md); when to commit:
   `.cursor/rules/auto-commit.mdc`).

## Output

```text
Covered:     <behavior → test file / test name>
Gaps:        <untested behavior and why; risk level>
Seams asked: <production changes needed for testability, if any>
Checks:      <typecheck / lint / test results>
```

## Do not

- Weaken or delete an assertion to make a test pass. Report the failure instead.
- Snapshot large blobs when a few targeted assertions say more.
- Add GitLab CI jobs or make Mira run tests as part of a review.

## Handoff

[`architect`](architect.md) → [`development`](development.md) → `testing` → back to
`development` for failures and requested seams.
