---
name: autonomous-task
description: >-
  Runs a Mira change end to end without supervision: scope, stop gate, design, code, tests,
  verification, commit, and a final report. Use for any task that changes code, config, harness
  packs, or docs in this repository, especially when the user wants the work done in the
  background and only wants to read the result.
---

# Autonomous task

Take a task from request to a green, committed change. The user reads only the final report, so
every decision you make on your own must be visible there.

## Flow

```
- [ ] 1. Snapshot the tree
- [ ] 2. Scope and acceptance criteria
- [ ] 3. Stop gate
- [ ] 4. Orient and design
- [ ] 5. Implement in increments
- [ ] 6. Verify (verify-change) and fix (fix-failing-checks)
- [ ] 7. Commit (commit-messages)
- [ ] 8. Report
```

### 1. Snapshot the tree

Run `git status --short` before touching anything. Every file already modified or untracked
belongs to the user. Never edit, format, stage, stash, or revert those files unless the task is
about them.

### 2. Scope and acceptance criteria

Restate the goal in two or three sentences and write the acceptance criteria as checks you can
run or observe. Pick the matching workflow from
[`.agents/workflows/`](../../workflows/README.md) and follow its steps inside this flow. Use the memory bank (`.agents/instructions/`) and `docs/` to fill gaps; ask only
about what neither the code nor the docs answer.

### 3. Stop gate

Stop and ask the user **before** writing code when any of these holds:

| Trigger | Why |
| --- | --- |
| The requirement is ambiguous, contradictory, or conflicts with an ADR | A wrong guess wastes the whole run |
| The ADR gate fires (`.cursor/rules/adr.mdc`): 2+ viable approaches, rejecting a convention, auth, deploy, contract, migration, queue | The team owns architecture decisions |
| A breaking change to `src/contracts/worker/` (schema bump) | Core and worker roll out separately |
| A new runtime or dev dependency in `package.json` | Supply chain and image size |
| A store schema change or data migration (Postgres, SQLite) | Irreversible in production |
| A change to what feeds the review idempotency key | Forces re-reviews on every open MR |
| Live GitLab write behavior, `MIRA_PUBLISHER`, approve logic, secrets, `deploy/`, release files | Visible to real users or ops |
| Removing a user-visible feature, env var, or policy field | Breaks operators' configs |

Ask everything in one batch, each question with options and your recommendation. Everything
not on this list you decide yourself and record in the report under "Decisions".

If the gate fires midway, stop at the last green state, commit it if it is a complete step, and
ask.

### 4. Orient and design

- Run graphify first: `graphify query "<question>"`, `graphify path "<A>" "<B>"`,
  `graphify explain "<concept>"`. Read files directly only after that.
- A change that crosses modules or touches a port, the contract, config, or the idempotency key
  needs a design note from the [`architect`](../../agents/architect.md) role. Keep it in the chat.
- A task with independent parts: use the `parallel-composer` skill.

### 5. Implement in increments

Follow the [`development`](../../agents/development.md) role. Small steps, each one compiling.
Recipes:

- conventions for helpers and config → [`conventions.md`](../../instructions/conventions.md);
- new env var or policy field → `add-config-field`;
- old deviations in files you already change (local `isPresent`, stray `process.env`) →
  `refactor-to-conventions`, as a separate `refactor(…)` commit; never beyond those files;
- an architectural decision the user approved → `create-adr`;
- tests → the [`testing`](../../agents/testing.md) role.

### 6. Verify and fix

Run the `verify-change` skill. On any failure, run `fix-failing-checks`. Do not move on with a
red check.

### 7. Commit

One commit per logically complete, green step (`commit-messages` skill). Stage explicit paths
only, never `git add -A` or `git add .`. Never push, amend pushed commits, or pass `--no-verify`.

### 8. Report

Reply in the user's chat language. Lead with the outcome.

```text
Result:     <done / partly done / blocked — one sentence>
Changes:    <what changed and why, by area>
Decisions:  <choices you made without asking, with the reason>
Checks:     <typecheck / lint / test results; anything not run and why>
Commits:    <short sha + subject>
Open:       <questions, risks, follow-ups; "none" if none>
```

## Do not

- Ask about things the code, docs, or this skill already answer.
- Skip a check, weaken a test, or add a lint suppression to get green.
- Touch the user's pre-existing changes, `dist/`, or release and version files.
- Put task status into `.agents/`; it lives in the chat or the MR.
