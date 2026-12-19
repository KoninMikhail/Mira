# Conventions cleanup

Bring existing code in line with [`conventions.md`](../instructions/conventions.md): helpers in
`src/shared` (§1), `process.env` only in `src/config` (§2), `index.ts` only re-exports and one
exported unit per file (§3), `es-toolkit` instead of a hand-rolled generic helper (§4),
`type-fest` instead of a hand-rolled utility type (§5). Run when
the user asks to clean up the project, a module, or one of these rules. The how is in
[`refactor-to-conventions`](../skills/refactor-to-conventions/SKILL.md);
this file sets the order.
Not for: the opportunistic refactor inside another task (the skill alone, on touched files).

```
- [ ] 1. Agree on the scope
- [ ] 2. Audit
- [ ] 3. Prerequisites
- [ ] 4. Clean up one module at a time
- [ ] 5. Sync docs
- [ ] 6. Report
```

## 1. Scope

- Which rules (§1, §2, §3, §4, §5, or all) and which modules. Without an explicit list, the scope is all
  rules over the modules in the order of step 4, as many as fit in one session.
- `git status --short` first. Pre-existing changes belong to the user; do not stage them.
- Behavior and public API stay the same. This workflow never ships a feature or a fix; a bug
  found on the way goes to the report (or to [`bug-fixing.md`](bug-fixing.md) after asking).

## 2. Audit

Run graphify on the module first (`graphify query "<module>"`), then collect the deviations:

```bash
# §3: index.ts with own code (declarations or local imports)
rg -n -g index.ts "^(export )?(declare )?(async )?(function|class|const|let|var|interface|enum|type \w)|^import " src
# §3: files with more than one exported unit (keep the counts above 1)
rg -c -g "!*.test.ts" -g "!index.ts" "^export (async )?(function|class|interface|abstract class) |^export const \w+ = (async )?\(" src
# §1: private copies of shared helpers
rg -n "function (isPresent|errorMessage|isRecord)\b" src
# §2: process.env outside src/config
rg -n "process\.env" src -g "!src/config/**"
```

The counts are a guide, not a verdict: a tight family (§3) or an allowed exception (§2) is not a
deviation. Write the list per module in the chat before changing anything.

## 3. Prerequisites

Step 1 of `refactor-to-conventions` (the `shared` layer in the lint plugin, config loading at
import). Check each one; do what the scope needs, in its own commit, before the modules that
depend on it. §3 needs no prerequisite.

## 4. Modules, one at a time

Order: lower layers first, so importers are cleaned against an already stable API.

1. `src/shared`, `src/contracts`
2. `src/core/domain`, `src/core/ports`, then the other `src/core/*`
3. `src/worker/*`
4. `src/adapters/*`, `src/observability`
5. `src/config`, `src/entrypoints/*`

Per module:

1. Steps 2–4 of `refactor-to-conventions` for the rules in scope: helpers, `process.env`, then
   layout (barrel first, then the file split, then the tests).
2. [`verify-change`](../skills/verify-change/SKILL.md): typecheck, lint, and test green; the
   number of tests is not lower than before the split.
3. `graphify update .`
4. One commit per module: `refactor(<scope>): …`, the body lists what moved where
   ([`commit-messages`](../skills/commit-messages/SKILL.md)).

Stop and ask ([`autonomous-task`](../skills/autonomous-task/SKILL.md) §3) when a module's public
exports would change, an import cycle can be broken only by moving code between modules, or a
change would touch the worker contract, the store schema, or the idempotency key.

## 5. Docs

Paths in the memory bank and `docs/` go stale after splits (`src/core/ports/index.ts` in
`architecture.md` and `codebase-map.md`, for example). Fix the paths the session moved, and remove
cleaned modules from the "Known deviations" lists in `conventions.md` and the skill. Commit as
`docs(agents): …` (and `docs(<area>): …` for `docs/`), separately from the code.

## 6. Report

Format of `autonomous-task` §8, plus: modules cleaned (one commit each), modules left with their
audit counts, and anything stopped at the gate.

## Done when

- Every module in scope passes the step 2 audit, apart from documented exceptions.
- Public exports of every touched module are unchanged.
- typecheck, lint, test are green after each commit.
