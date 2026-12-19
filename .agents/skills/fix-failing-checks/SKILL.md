---
name: fix-failing-checks
description: >-
  Fixes a failing typecheck, lint, or test run in Mira by finding the root cause, without
  weakening tests or suppressing rules, and stops with a report after a bounded number of
  attempts. Use when npm run typecheck, lint, or test fails, or when the stop hook reports a
  failure.
---

# Fix failing checks

## 1. Triage

Fix in this order, because earlier failures cause later ones: `typecheck` → `lint` → `test`.
Read the **first** error in full before changing anything.

Narrow the loop:

```bash
node --test src/path/to/file.test.ts         # one test file
npx tsc -p tsconfig.json --noEmit             # src only
npx tsc -p tsconfig.test.json --noEmit        # tests only
npx oxlint src/path/to/file.ts                # one file
```

## 2. Whose failure is it

Compare the failing files with the files you changed (`git diff --name-only`) and with the
snapshot taken at the start of the task.

- Your change broke it → fix it.
- It fails in files you did not touch and does not depend on your change → do not fix it.
  Report it to the user with the error and stop working on it.
- Unsure → say so in the report; do not guess.

Never use `git stash`, `git checkout -- <file>`, or `git reset` to test a hypothesis: the tree
may hold the user's uncommitted work.

## 3. Fix the root cause

Write down a one-line hypothesis, change the smallest thing that tests it, rerun the narrow
check, then the full check.

| Check | Typical causes in this repo |
| --- | --- |
| typecheck | missing `.ts` extension in a relative import; a port signature changed but a fake in `src/core/ports/fakes.ts` or `src/worker/testing/fakes.ts` did not; a barrel `index.ts` export missing |
| lint `mira(layer-boundaries)` | an import across layers; move the code or add a port, never disable the rule |
| lint other | unused code, legibility rules; fix the code, `lint:fix` only for autofixable rules in your files |
| test | behavior changed on purpose → update the assertion **and** say so in the report; otherwise the code is wrong |

## 4. Forbidden fixes

- Deleting, skipping (`test.skip`, `todo`), or loosening a test or assertion to make it pass.
- `@ts-ignore`, `@ts-expect-error`, `as any`, `as unknown as T` to silence the compiler.
- `oxlint-disable` comments or config changes to silence a rule.
- Editing `dist/`, `tsconfig*.json`, or `.oxlintrc*` to get green, unless that file is the task.

## 5. Bounded attempts

- At most **3 attempts per distinct failure**. An attempt is one hypothesis plus a rerun.
- A test that fails once and passes on an unchanged rerun is flaky: report the test name; do not
  hide it.
- After 3 failed attempts, stop. Leave the tree in the last state that compiles, do not commit
  the broken step, and report:

```text
Failing:     <check, file, test name, first error line>
Tried:       <hypotheses and what each showed>
Suspect:     <most likely cause>
Need:        <what decision or information unblocks it>
```
