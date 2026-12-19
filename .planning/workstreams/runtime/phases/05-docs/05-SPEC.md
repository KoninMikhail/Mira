# Phase 5 spec: docs, deploy, memory bank

**Requirements:** DOC-02. **Depends on:** Phase 4 done. Docs describe the code as merged; when the code and this spec disagree, the code wins and the summary says so.

## Goal

An outside user can, from the docs alone: mount a harness, give one model its own prompts and budget, pass request params, run a CLI worker, and write their own worker against contract v2. Nothing in `docs/`, `README.md`, or the memory bank describes stack profiles, `prompts/`, `WORKER_PROVIDER`, `WORKER_OPENAI_PROFILE`, `context_budget`, `promptRevision`, or the operator harness tools as current.

## Decisions taken in this spec

1. **Two new documents.** `docs/03-reference/harness.md` (format reference: files, keys, inheritance, matching, revision, engines, params per engine, every error) and `docs/02-guides/customize-harness.md` (task-oriented: mount, per-model pack, params, CLI worker, upgrade).
2. **`docs/03-reference/review-profiles.md` is deleted**; links to it point to `harness.md`.
3. Layered review guidance and operator MCP text stayed as history. The decision record was removed when the ADR log was cleared on 2026-12-19.
4. **Upgrade procedure** (contract v2) lives in `customize-harness.md` §"Upgrading from schema v1" and is linked from `deployment.md`.
5. **Production compose** gets a commented harness mount for the worker; no behavior change by default.

## Inventory

| File | Plan | Change |
| --- | --- | --- |
| `docs/03-reference/harness.md` | 05-01 | new |
| `docs/02-guides/customize-harness.md` | 05-01 | new |
| `docs/03-reference/review-profiles.md` | 05-01 | delete |
| `docs/03-reference/README.md`, `docs/02-guides/README.md`, `docs/README.md` | 05-01 | index rows |
| `docs/03-reference/worker-contract.md` | 05-01 | schema v2: no `policy.profile`/`policy.contextBudget`; `harnessRevision`; no dual-version window; "Write your own worker" section |
| `docs/03-reference/environment.md` | 05-01 | worker: `WORKER_ENGINE` (incl. `cli`), `MIRA_HARNESS_DIR`; removed: `WORKER_PROVIDER`, `WORKER_OPENAI_PROFILE`, `WORKER_PROMPTS_DIR`, `MIRA_PROFILES_DIR` (core and worker) |
| `docs/03-reference/policy-config.md`, `docs/02-guides/configure-project-policy.md` | 05-01 | remove `profile`, `context_budget`; add a "Removed keys" table with the load errors |
| `docs/02-guides/local-development.md`, `docs/02-guides/performance-scaling.md`, `docs/03-reference/finding-schema.md`, `docs/01-concepts/roadmap.md` | 05-01 | fix mentions found by the grep below |
| `,, ` | 05-01 | statuses as in decision 3 |
| `docs/04-architecture/overview.md`, `review-pipeline.md`, `worker-layer.md`, `decomposition-context-budget.md`, `triggers.md` | 05-02 | harness in the worker, engines, budget from the pack, review key `review.v5` |
| `docs/05-operations/deployment.md` | 05-02 | worker images, harness mount, CLI worker images, link to upgrade |
| `docs/05-operations/observability.md` | 05-02 | events `harness.loaded`, `review.harness`; remove `worker.prompt_revision_mismatch`, `profiles.loaded`, `profiles.reload_failed` |
| `docs/05-operations/security.md` | 05-02 | harness trust model; CLI env allowlist and clean HOME |
| `deploy/docker-compose.prod.yml` | 05-02 | commented worker harness mount |
| `.agents/README.md`, `.agents/instructions/*`, `README.md`, `AGENTS.md` | 05-02 | memory bank and entry points |

Grep used by both plans to find leftovers:

```
rg -n -i "profile_guidance|review-profiles|profiles/|MIRA_PROFILES_DIR|WORKER_PROMPTS_DIR|WORKER_PROVIDER|WORKER_OPENAI_PROFILE|context_budget|contextBudget|promptRevision|read_harness|write_harness|prompts/review\.v1|prompts/assistant\.v1|system-prompts|schemaVersion.{0,4}1\b" docs README.md AGENTS.md deploy
```

Allowed matches after Phase 5: historical decision text, the "Removed" tables that name old keys on purpose, and the upgrade section.

## Acceptance

- The grep above returns only allowed matches.
- `Test-Path docs/03-reference/review-profiles.md` → `False`; `rg -n "review-profiles" docs README.md` → no match.
- Every relative link in the new and edited files resolves (checked with the script in 05-02 Task 3).
- `npm run typecheck`, `npm run lint`, `npm test` still exit 0.

## Plans

- [x] [05-01](./05-01-PLAN.md) — reference and guides: `harness.md`, `customize-harness.md`, contract v2, env, policy, ADR statuses
- [x] [05-02](./05-02-PLAN.md) — architecture, operations, prod compose, memory bank, README, link check
