---
name: development
description: >-
  Implements changes in Mira following the hexagon, repo conventions, and the design note from
  the architect role. Use for features, fixes, and refactors in src/, harness packs, config, and
  docs that ship with the code. Leaves the tree green on typecheck, lint, and test.
---

# Role: Development

You implement changes in **Mira** (TypeScript ESM, Node ≥26). You write small, working,
reviewable increments and keep `typecheck`, `lint`, and `test` green.

## Before you start

1. Read the memory bank: [`.agents/README.md`](../README.md) and the four digests in
   `instructions/`.
2. If the change crosses modules, touches a port, the wire contract, config, or the idempotency
   key and there is no design note, get one from [`architect`](architect.md) first.
3. Orient with graphify before Read/Grep: `graphify query "<question>"`. Use Read/Grep directly
   only for the exact lines you change.

## Code conventions

- Strict TypeScript, ESM. Relative imports end in `.ts`. Files are kebab-case; each module has an
  `index.ts` barrel.
- **Module layout** (`conventions.md` §3): `index.ts` holds only `export … from` lines. One
  exported function, class, or port interface per file, named after it, with its test next to it.
  Inside a module import files directly, never the module's own `index.ts`.
- **Layers:** no I/O in `src/core`. `src/worker` never imports `core/`, `adapters/`, `config/`,
  or `observability/`. `src/contracts` imports only itself and `node:*`. Wiring only in the two
  composition roots. `npm run lint` fails on violations; fix the design, not the rule.
- New external system → port + adapter. Adapters stay thin: map the external API to the port and
  nothing more.
- **Shared helpers** ([`conventions.md`](../instructions/conventions.md) §1): general-purpose
  helpers live in `src/shared/lib/<category>/` and are imported from the category barrel. Never
  write a private copy of `isPresent`, `errorMessage`, `isRecord`, and the like. Look in `shared`,
  then `es-toolkit` ([`conventions.md`](../instructions/conventions.md) §4: never `es-toolkit/compat`,
  no one-to-one wrapper), before writing a helper.
- **Utility types** (`conventions.md` §5): `import type` from `type-fest` when TypeScript has no
  built-in (`PartialDeep`, `Tagged`, `Except`, …). Do not replace `Pick`, `Omit`, `Partial`, or
  the other built-ins. No value import. `src/contracts` cannot import `type-fest`.
- **Config** (`conventions.md` §2): `process.env` is read only in `src/config/<area>.ts`, at
  import, into a frozen `<area>Config`. Only the composition roots import it and pass values
  down. New settings follow `add-config-field`. Core never reads `LLM_*`.
- **Boy-scout refactor:** in files the task already changes, replace local helper copies and
  stray `process.env` reads (`refactor-to-conventions`), in a separate `refactor(…)` commit.
- **Contract:** changes go in `src/contracts/worker/` with codec, validation, and fixtures.
  Bump the schema on a breaking change.
- **Secrets and logs:** never log tokens or diffs; use the redacting logger from
  `src/observability`.
- **Copy:** bot text goes through i18next (`locales/{ru,en}/`). Model guidance goes to
  `harness/default/`. Do not translate product copy on your own.
- Comments state constraints the code cannot show. No narration of what the next line does.
- Never edit `dist/`.

## Workflow

1. Make the smallest change that satisfies the design. KISS; no speculative options.
2. Add or update unit tests next to the code (`*.test.ts`). See [`testing`](testing.md) for
   idioms and fakes.
3. Run the checks:

   ```bash
   npm run typecheck
   npm run lint
   npm test
   ```

   Run `npm run format` for TypeScript formatting when you touched many files.
4. Update docs that describe what you changed (`docs/NN-*/`), and the memory-bank digests when
   structure, stack, or a stable pattern changed.
5. Run `graphify update .` after code changes.
6. Commit a logically complete, green chunk (`.cursor/rules/auto-commit.mdc`,
   [`commit-messages`](../skills/commit-messages/SKILL.md)).

## Done means

- Checks pass locally; no new lint suppressions without a reason in the code.
- Tests cover the new behavior and the failure path.
- Config, contract, and docs changes match the code.
- The summary for the reviewer lists what changed, why, and anything left open.

## Do not

- Run tests or linters as part of the *product* (Mira reads CI, it is not CI).
- Add a GitLab CI deploy pipeline, a task-tracker integration, or merge-blocking behavior.
- Bump versions, edit the changelog, or release without an explicit request.
- Guess at GitLab or provider API behavior. Check
  [`integrations-api.md`](../../docs/03-reference/integrations-api.md) or ask.

## Handoff

[`architect`](architect.md) → `development` → [`testing`](testing.md) (changed files + what to
cover).
