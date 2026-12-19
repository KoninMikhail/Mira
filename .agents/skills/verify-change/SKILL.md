---
name: verify-change
description: >-
  Verifies a Mira change before it is committed or handed over: runs typecheck, lint, and tests,
  formats only the changed files, reviews the diff against the hexagon, config, contract, and
  security invariants, and syncs docs and the code graph. Use before every commit and before
  reporting a task as done.
---

# Verify a change

The goal is that the user never has to re-check your work. Run every step; report anything you
skipped and why.

## 1. Scope

```bash
git status --short
git diff --stat
```

List the files you changed. Files that were dirty before your task started are not yours: do
not format or stage them, but mention them if they make a check fail.

## 2. Mechanical checks

```bash
npm run typecheck     # ~15 s
npm run format:check  # ~2 s
npm run lint          # ~1 s
npm test              # ~15 s
```

All four must pass. These are exactly what CI runs. On failure, use `fix-failing-checks`.

Formatting: `npm run format` runs oxfmt plus the project line-break pass (multiline ternaries,
braceless `if`/`else` bodies on the next line). Format your own files by passing them through:

```bash
npm run format -- <changed .ts/.mjs/.json/.yml files>
```

`test/integration/*` is outside `npm test`. If you changed the RabbitMQ transport, the command
ledger, or `src/worker/runtime`, say in the report that the integration tests were not run.

## 3. Diff self-review

Read your whole diff (`git diff`, plus new files) once, as a reviewer would. Check:

**Architecture**
- [ ] No I/O, network, filesystem, or model calls in `src/core`.
- [ ] Wiring only in `src/entrypoints/main.ts` or `src/entrypoints/worker/main.ts`.
- [ ] New external system → port plus a thin adapter; no logic in the adapter.

**Config and contract**
- [ ] No new `process.env` outside `src/config` (exceptions: `conventions.md` §2); no new import
      of `src/config` outside the composition roots.
- [ ] New env var: parsed in `src/config/`, fails at startup, listed in `.env.example` and
      `docs/03-reference/environment.md` (`add-config-field`).
- [ ] No new private copy of a general helper; it is imported from `src/shared/lib`, or added
      there with a test (`conventions.md` §1).
- [ ] Touched files with old deviations: fixed in a separate `refactor(…)` commit
      (`refactor-to-conventions`), or left with a reason in the report.
- [ ] New policy field: types, parser, defaults, `docs/03-reference/policy-config.md`,
      `deploy/config.example.yml`.
- [ ] Contract change: codec, validation, fixtures, `docs/03-reference/worker-contract.md`;
      breaking → schema bump (a stop-gate item).
- [ ] Idempotency key unchanged, or the change was approved.

**Safety**
- [ ] No tokens, keys, or diff text in logs; the redacting logger from `src/observability`.
- [ ] No secrets or `.env` files staged.
- [ ] Bot copy goes through `locales/ru` **and** `locales/en`; model guidance goes to `harness/`.

**Hygiene**
- [ ] No `dist/` edits, leftover `console.log`, commented-out code, or stray files.
- [ ] No new `oxlint-disable`, `@ts-ignore`, `@ts-expect-error`, or `as any` without a reason in
      the code.
- [ ] Comments state constraints only; no narration.
- [ ] Tests cover the new behavior and its failure path (the `testing` role).

Fix what you find, then rerun step 2.

## 4. Docs and memory bank

- Behavior, env, policy, contract, or API changed → update the matching `docs/NN-*/` file.
- Structure, stack, or a stable pattern changed → update `.agents/instructions/`.
- Do not write task status anywhere in `docs/` or `.agents/`.

## 5. Code graph

After code changes:

```bash
graphify update .
```

## 6. Result

```text
Checks:   typecheck ✓/✗, format:check ✓/✗, lint ✓/✗, test ✓/✗ (N passed)
Format:   own files formatted | not needed
Review:   <issues found and fixed; "clean" if none>
Docs:     <files updated | not needed>
Not run:  <integration tests or anything skipped, with reason>
```
