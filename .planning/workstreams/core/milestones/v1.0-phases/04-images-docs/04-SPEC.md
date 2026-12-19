# Phase 4 spec: images, dependencies, docs

**Requirements:** RM-04, RM-05 · **Depends on:** core Phases 2 and 3 (core no longer checks out git or calls a model; typed-delivery gone) · **Changes live behavior:** deployment topology only

## Goal

Deployment and docs match the core/worker split: a slim `core` image (no `git`,
no Cursor CLI, no model SDKs, no `pg`-less constraint) for `api`/`poller`/`orchestrator`,
a separate `worker` image (git, prompts, model SDKs, no `pg`), `main.ts` that
rejects `ROLE=worker`, per-service compose env with no cross-leak of secrets, and
docs/ADRs/memory-bank updated to the final shape.

## Decisions taken in this spec

- **Two Dockerfile targets in one multi-stage `deploy/Dockerfile`:** a shared `build` stage, then a `core` target and a `worker` target.
  - `core` (OD-1): `ca-certificates` only — **no `git`, no Cursor CLI**; copies `dist`, `locales`, `prompts`, `profiles` (OD-1 keeps the fingerprint inputs);
    does **not** copy `schema/` (core no longer validates findings); prunes the model SDKs (`openai`, `@anthropic-ai/sdk`, `@cursor/sdk`, `@opencode/sdk`) from
    `node_modules`; `ENTRYPOINT` is `deploy/entrypoint.sh` (ROLE = `api`|`poller`|`orchestrator`).
  - `worker`: `git` + `ca-certificates`; copies `dist`, `prompts`, `profiles`, `schema`; installs with `--omit=optional` so `pg` (an optionalDependency) is absent;
    `ENTRYPOINT` runs `node dist/entrypoints/worker/main.js` directly (no ROLE).
- **`cursor-agent` / `CURSOR_API_KEY` / `cursor-agent-via-proxy.sh` are removed** from `deploy/Dockerfile` and `scripts/app/gen-secrets.sh`.
  Note: `cursor-agent-via-proxy.sh` does not exist in the repo at planning time; the task only removes references if the file reappears.
- **`main.ts` rejects `ROLE=worker`.** Worker Phase 6 (plan 06-05) made `worker` a deprecated alias of `orchestrator`; this phase removes the alias and the
  deprecation warning. Role parsing is extracted to `src/entrypoints/role.ts` (`type Role = 'api' | 'poller' | 'orchestrator'`, `parseRole`) with a `role.test.ts`
  that asserts `parseRole('worker')` throws and the three valid roles pass (`main.ts` itself has no unit tests).
- **Per-service compose env, no secret cross-leak.** Core services (`api`, `poller`, `orchestrator`) get DB/GitLab access but no worker LLM key; the `worker`
  service gets its LLM key and git token but no `DATABASE_URL`/`GITLAB_TOKEN`. Worker secrets use compose `secrets:` files, not the shared `.env`.
- **The stale single-node `deploy/docker-compose.yml` is deleted.** It targets SQLite + the old single image; post-cleanup the stack needs Postgres and the
  split images. (The MVP story moves to the dev compose.) This is a deviation note vs. the roadmap's "drop or align" — we drop.
- **Lint: `core` → `adapter` is forbidden** once Phase 3 removed the typed core tests that imported adapters (verified before the rule is tightened).
- **Docs sync.** Reference docs and the memory bank match the split. The
  "target architecture" status is removed from `worker-layer.md`. `docs/01-concepts/typed-review-workers.md` layout points at `worker-layer.md`.

## Removal / change list

- `deploy/Dockerfile` — rewritten as multi-stage with `core` and `worker` targets; `git`/Cursor CLI/model SDKs removed from `core`; `pg` omitted from `worker`.
- `deploy/entrypoint.sh` — core-only (ROLE `api`|`poller`|`orchestrator`); rejects `MIRA_PROCESS=worker` (that lives in the worker image).
- `src/entrypoints/role.ts` (new) + `role.test.ts` (new); `src/entrypoints/main.ts` uses them and rejects `worker`.
- `deploy/docker-compose.prod.yml` — core services on the `core` image/target with no worker LLM key; a real `worker` service on the `worker` target with its own
  secrets and no DB/GitLab env; compose `secrets:` block.
- `deploy/docker-compose.dev.yml` — aligned to the two images (dev worker builds the `worker` target or `Dockerfile.dev`).
- `deploy/docker-compose.yml` — deleted.
- `scripts/app/gen-secrets.sh`, `up.sh`, `scripts/lib/common.sh`, `scripts/tools/{scale-workers.sh,shell.sh}`, `build.sh`, `scripts/README.md`, `.env.example` —
  remove `CURSOR_API_KEY`, add worker secret files, update role/service names, update the build to produce both images.
- `scripts/lint/oxlint-plugin.mjs` (+ test) — forbid `core` → `adapter`.
- + `; `docs/04-architecture/{overview.md,review-pipeline.md,worker-layer.md}`;
  `docs/03-reference/{ports.md,environment.md}`; `docs/05-operations/{deployment.md,security.md}`; `docs/01-concepts/typed-review-workers.md`;
  `docs/_ai/{architecture.md,codebase-map.md,tech-stack.md}`.

## Out of scope

- `deploy/Dockerfile.dev` internals beyond pointing the dev worker at the right target (dev keeps git + watch).
- Worker-side code and the worker's own config docs (worker workstream owns them).
- Metrics/observability changes.

## Acceptance

- `docker build -f deploy/Dockerfile --target core -t mira-core:check ..` and `--target worker -t mira-worker:check ..` both succeed.
- `docker run --rm --entrypoint sh mira-core:check -c "command -v git || echo no-git"` → `no-git`; the model SDK folders are absent under `node_modules`.
- `docker run --rm --entrypoint sh mira-worker:check -c "ls node_modules/pg || echo no-pg"` → `no-pg`.
- `docker run --rm mira-core:check` (no env) fails with the role error (`Unknown ROLE ...`), not `ERR_MODULE_NOT_FOUND`.
- `docker compose -f deploy/docker-compose.prod.yml --env-file <tmp> config` shows no `DATABASE_URL`/`GITLAB_TOKEN`/LLM key in the worker service and no
  worker LLM key in core services.
- `rg -n "CURSOR_API_KEY|cursor-agent" deploy scripts` → no match.
- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` green; docs reviewed against the code.

## Plans

- [x] [04-01](./04-01-PLAN.md) — Dockerfile targets, entrypoint, `ROLE=worker` rejection, lint `core`→`adapter`
- [x] [04-02](./04-02-PLAN.md) — compose per-service env, worker secrets, scripts, `.env.example`
- [x] [04-03](./04-03-PLAN.md) — ADR supersede headers, reference/operations docs, memory bank
