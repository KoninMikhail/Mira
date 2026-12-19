# How to execute a worker or core plan

Read this once before the first plan. Every `NN-MM-PLAN.md` in
`.planning/workstreams/worker/phases/` and `.planning/workstreams/core/phases/`
assumes these rules.

## Inputs

- [INTERFACES.md](./INTERFACES.md) — exact names and signatures. It wins over
  every other document.
- The phase `NN-SPEC.md` — what the phase must deliver and what it must not touch.
- The plan — ordered tasks. Do them in order. Do not merge tasks.

## Task 0: preconditions (every plan)

Every plan starts with **Task 0: Preconditions**. It lists checks with the exact
command and the expected result.

1. Run every check.
2. If **any** check does not match, **stop**. Do not edit files. Do not try to
   fix the mismatch yourself. Report to the user:
   - which check failed,
   - the command,
   - the expected and the actual output.
3. Only when all checks pass, continue with Task 1.

Typical checks:

- `git status --porcelain` shows no changes in the files this plan touches.
  Unrelated dirty files are allowed; never stage them.
- The previous plan's files exist (`Test-Path <file>` in PowerShell or
  `node -e "process.exit(require('node:fs').existsSync('<file>')?0:1)"`).
- A symbol the plan relies on still exists with the expected signature
  (`rg -n "<pattern>" <file>` returns the expected line).
- `npm run typecheck`, `npm run lint`, `npm test` are green **before** the change.

## Writing code

- Follow the order inside a task: write the test, run it and see it fail for
  the expected reason, implement, run it green.
- A "copy" task means: copy the file content, change only what the task lists
  (imports, renamed types), keep comments and behavior. Do not refactor.
- Never import across forbidden layers (INTERFACES.md §1).
- No new runtime dependencies unless the plan names the package and version.
- Do not edit files outside the plan's `files_modified` list. If you need to,
  stop and ask.

## Checks after each task

```bash
npm run typecheck
npm run lint
npm test
```

All three must pass before a commit. Integration tests that need Docker
are run only when the plan says so.

## Commits

- One commit per task unless the task says otherwise.
- Conventional Commits, English, subject ≤ 100 characters, no trailing period.
  Scope is given in each task (`contracts`, `worker`, `rabbit`, `llm`, ...).
- Stage files explicitly (`git add <path> ...`). Never `git add -A` or `git add .`.
- Write a multi-line message to a temp file and run `git commit -F <file>`.
- Never `--no-verify`, `--amend` on pushed commits, `push`, or `force-push`.

## When something is unclear

Stop and ask. Do not guess a signature, an env var name, a file path, or an
expected value. A wrong guess costs more than a question.

## Finishing a plan

1. All tasks committed, checks green.
2. Write `NN-MM-SUMMARY.md` next to the plan: what changed (files), test
   count added, deviations (with reason), follow-ups.
3. Tick the plan in the phase `NN-SPEC.md` "Plans" list and update
   `STATE.md` (`current_phase`, `current_plan`, `last_activity`).
4. Commit the summary and state: `docs(planning): summarize NN-MM <topic>`.
