# Phase 6 spec: remove the poller

**Requirements:** POLL-01, POLL-02, DOC-01 (docs synced) · **Depends on:** Phase 5 (the reconcile loop exists, so nothing of the poller loop is lost) · **Changes live behavior:** yes, breaking — `ROLE=poller` and a policy file with `discovery` stop working

**How to execute:** read [PLAN-CONVENTIONS.md](../../../worker/PLAN-CONVENTIONS.md) once. This spec replaces `INTERFACES.md` for the phase. If a plan and this spec disagree, this spec wins. If something is not covered, stop and ask.

## Goal

The poller role, its code, its compose services, and its env are gone. `discovery` is gone from the policy config: a file that still has it fails at load with a message that says what to do. Docs describe webhooks (hand-made or auto) and ChatOps as the only triggers.

## Decisions taken in this spec

- **`ROLE=poller` throws a dedicated error**, like `ROLE=worker`: `ROLE=poller was removed: reviews start from webhooks (see MIRA_AUTO_WEBHOOK).` `Role` becomes `'api' | 'orchestrator'`.
- **A `discovery` key fails loudly.** `parsePolicyConfig` throws `config.discovery: removed; delete this key (projects connect through webhooks)` when the root object has the key, whatever its value. Silent ignore was rejected: the operator should learn that the list no longer does anything.
- **`MIRA_STORE=postgres` becomes mandatory for every core role.** The existing check exempted only the poller. The SQLite store adapter stays in the tree, unreachable; removing it is a follow-up, not this phase.
- **The orchestrator's `handled` set goes.** Only the poller added to it; the orchestrator only deleted from it. `onWaiting` keeps the CI retry timer. `onCiMayChange` is no longer passed by `main.ts`; the optional hook stays in `pipeline.ts` (its tests use it), and its doc comment drops the poller wording.
- **`VcsMrLister`, `MrSummary`, and `GitLabReader.listOpenMergeRequests` are deleted.** Nothing else uses them.
- **Historical decision text was not rewritten in this phase.** The decision record was removed when the ADR log was cleared on 2026-12-19.
- **Commits that break configs carry a footer** `BREAKING CHANGE: ...` so release-please bumps the version and lists it.

## Removal list

Deleted: `src/entrypoints/poller/` (`index.ts`, `poller.ts`, `poller.test.ts`).

Edited, code: `src/entrypoints/role.ts`, `src/entrypoints/role.test.ts`, `src/entrypoints/main.ts`, `src/core/ports/index.ts`, `src/adapters/vcs/gitlab/reader.ts`, `src/core/orchestrator/pipeline.ts` (comment), `src/core/ci/classify.ts` (comment), `src/core/ports/fakes.ts` (comment), `src/adapters/queue/rabbit/dedup.ts` (comment), `src/entrypoints/worker-bridge.ts` (comment), `src/core/policy/types.ts`, `src/core/policy/index.ts`, `src/config/policy-config.ts`, `src/adapters/operator/policy-harness.ts`, `src/adapters/operator/mcp/server.ts` (description), tests `src/core/policy/policy.test.ts`, `src/adapters/operator/policy-harness.test.ts`, `src/config/route-catalog.test.ts`.

Edited, deploy and scripts: `deploy/docker-compose.dev.yml`, `deploy/docker-compose.prod.yml`, `deploy/entrypoint.sh`, `deploy/Dockerfile` (comments), `deploy/config.example.yml`, `.env.example`, `scripts/app/build.sh`, `scripts/app/gen-secrets.sh`, `scripts/tools/scale-workers.sh`, `scripts/tools/shell.sh`, `scripts/README.md`.

Edited, docs: listed in [06-03](./06-03-PLAN.md).

## Out of scope

- Removing the SQLite store adapter (`src/adapters/store/sqlite/`, `MIRA_DB_PATH`) — follow-up.
- Backfill review of MRs that were open before onboarding (Future in REQUIREMENTS).
- Rewriting historical ADR bodies or `.planning/` history.
- `src/adapters/llm/opencode/prompt.test.ts` and `docs/01-concepts/custom-model-mcp.md` mention "project discovery" of a CLI tool — unrelated, do not touch.

## Acceptance

- `rg -n -i "poller|runPoller|POLL_INTERVAL|VcsMrLister|MrSummary|listOpenMergeRequests" src deploy scripts .env.example` → only the `ROLE=poller was removed` error and its test.
- `rg -n "discovery" src deploy` → only the `config.discovery: removed` error, its test, and the unrelated `opencode/prompt.test.ts` line.
- `rg -n -i "poller|POLL_INTERVAL|discovery\.projects" docs` → only sentences that say the poller or `discovery` was removed (06-03 lists them).
- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` exit 0.

## Plans

- [x] [06-01](./06-01-PLAN.md) — remove the poller role, code, port, compose services, and env
- [x] [06-02](./06-02-PLAN.md) — remove `discovery` from the policy config
- [x] [06-03](./06-03-PLAN.md) — supersede and sync docs and the memory bank
