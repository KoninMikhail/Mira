# Agent assets — Mira Review Bot

Memory bank: a short, stable snapshot of the project. Read it before every task.
It links to [`docs/`](../docs/README.md) instead of copying it. Task status lives in
the MR or chat, never here.

## Read in order

1. [`instructions/project-brief.md`](instructions/project-brief.md) — what Mira is, boundaries, locked decisions
2. [`instructions/tech-stack.md`](instructions/tech-stack.md) — stack, commands, env, images, external services
3. [`instructions/architecture.md`](instructions/architecture.md) — hexagon, processes, review and assistant flows
4. [`instructions/codebase-map.md`](instructions/codebase-map.md) — repo tree, lookup table, where new code goes
5. [`instructions/conventions.md`](instructions/conventions.md) — helpers from `src/shared`, `es-toolkit` before a new
   generic helper, `type-fest` before a new utility type, `process.env` only in `src/config`,
   `index.ts` only re-exports, one exported unit per file (read before writing or editing code)

## Full docs (source of truth)

| Need | Go to |
| --- | --- |
| First run, local env | [`docs/00-onboarding/`](../docs/00-onboarding/README.md), [`02-guides/local-development.md`](../docs/02-guides/local-development.md) |
| Goals, glossary, roadmap | [`docs/01-concepts/`](../docs/01-concepts/README.md) |
| Env, ports, contracts, policy, harness, findings schema | [`docs/03-reference/`](../docs/03-reference/README.md) |
| Architecture and pipeline | [`docs/04-architecture/`](../docs/04-architecture/README.md) |
| Decisions | [`docs/04-architecture/adr/`](../docs/04-architecture/adr/README.md) |
| Deploy, security, release | [`docs/05-operations/`](../docs/05-operations/README.md) |

## Layout of `.agents/`

- `instructions/` — memory-bank digests, one stable topic per file.
- `skills/<name>/SKILL.md`, `workflows/`, `agents/` — procedures, flows, role prompts (not memory).
- Role prompts in `agents/`: [`architect`](agents/architect.md) (design note, ADR gate),
  [`development`](agents/development.md) (implementation), [`testing`](agents/testing.md) (tests, gaps).
  Flow: architect → development → testing.
- Workflows in `workflows/` chain roles and skills per task kind: feature, bug, harness change,
  worker contract change, LLM engine, memory-bank sync, conventions cleanup. Pick one in
  [`workflows/README.md`](workflows/README.md).
- Agent rules: [`.cursor/rules/`](../.cursor/rules/). `docs/_ai/` only redirects here.

## Skills

Cursor loads skills from `.agents/skills/`. Start unsupervised work with `autonomous-task`; it
calls the others.

| Skill | Use for |
| --- | --- |
| [`autonomous-task`](skills/autonomous-task/SKILL.md) | A change end to end: stop gate, design, code, checks, commit, report |
| [`verify-change`](skills/verify-change/SKILL.md) | Checks and diff self-review before every commit |
| [`fix-failing-checks`](skills/fix-failing-checks/SKILL.md) | Red typecheck/lint/test: root cause, bounded attempts |
| [`commit-messages`](skills/commit-messages/SKILL.md) | Conventional Commits, scopes, staging, Windows |
| [`create-adr`](skills/create-adr/SKILL.md) | Writing and superseding ADRs |
| [`add-config-field`](skills/add-config-field/SKILL.md) | New env var or policy field |
| [`refactor-to-conventions`](skills/refactor-to-conventions/SKILL.md) | Move helpers to `shared`, `process.env` to `src/config`, empty barrels, split files |
| [`parallel-composer`](skills/parallel-composer/SKILL.md) | Fan out independent subtasks (manual invocation) |

Safety net: the project `stop` hook ([`.cursor/hooks.json`](../.cursor/hooks.json)) runs
`typecheck`, `lint`, and `test` when a turn ends with unchecked changes in `src/`, `scripts/`,
`test/`, `.cursor/hooks/`, or build config, and sends the agent back on failure.

## Updating

Update `instructions/` when structure, stack, or a stable pattern changes. On "update memory bank",
re-check every digest against the code: `codebase-map` / `architecture` first, then `tech-stack`, then the rest.
