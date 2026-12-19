---
phase: 04-images-docs
plan: "02"
subsystem: deploy
tags: [docker, compose, secrets, worker, core]

requires:
  - phase: 04-01
    provides: Dockerfile targets core and worker, ROLE=worker rejected
provides:
  - Prod api, poller, and orchestrator build mira-review-bot:core
  - Prod worker builds mira-review-bot:worker with file secrets and no env_file
  - Worker URL and model names live in deploy/.env.worker, not the core env file
  - Operator scripts create the secrets directory and build both images
affects: [core-04-03]

tech-stack:
  added: []
  patterns:
    - "Core env_file is deploy/.env. Worker interpolation is deploy/.env.worker. Token bytes are files under ${MIRA_BASE}/secrets."
    - "Dev core uses the core image target. The dev worker keeps Dockerfile.dev and node --watch."

key-files:
  created: []
  modified:
    - deploy/docker-compose.prod.yml
    - deploy/docker-compose.dev.yml
    - .env.example
    - .gitignore
    - scripts/lib/common.sh
    - scripts/app/gen-secrets.sh
    - scripts/app/up.sh
    - scripts/app/build.sh
    - scripts/root/setup-dirs.sh
    - scripts/tools/scale-workers.sh
    - scripts/tools/shell.sh
    - scripts/README.md

key-decisions:
  - "Worker LLM and git token bytes are Compose file secrets. URL and model names are in deploy/.env.worker so core's env_file cannot forward them."
  - "Dev worker stays on Dockerfile.dev with node --watch and a src bind mount. Core dev services build target core and drop checkout env."
  - "shell.sh still defaults to the worker service, which exists beside orchestrator."
  - "Prod compose requires WORKER_LLM_BASE_URL and WORKER_MODELS. INTERFACES marks models optional and the base URL required only for openai; the default provider is openai."

patterns-established:
  - "Do not put WORKER_* keys in deploy/.env. Core loads that file."

requirements-completed: [RM-04]

duration: 18min
completed: 2026-12-16
---

# Phase 4 Plan 02: Split Deploy and Secrets Summary

**Prod compose runs `mira-review-bot:core` and `mira-review-bot:worker`, with worker tokens in files and worker settings outside the core env file.**

## Performance

- **Duration:** 18 min
- **Started:** 2026-12-16T18:29:00Z
- **Completed:** 2026-12-16T18:47:08Z
- **Tasks:** 5 (Task 0 recorded, Tasks 1–4 done)
- **Files modified:** 13 (one of them deleted)

## Accomplishments

- Core services (`api`, `poller`, `orchestrator`) build `mira-review-bot:core`, keep `deploy/.env`, and no longer mount checkouts.
- The `worker` service builds `mira-review-bot:worker`, has no `env_file`, and mounts `worker_llm_api_key` and `worker_git_token`.
- `deploy/docker-compose.yml` is removed. Dev core points at target `core`. The dev worker keeps `Dockerfile.dev`, `node --watch`, and the src bind mount.
- Scripts drop `CURSOR_API_KEY`, create `${MIRA_BASE}/secrets`, and build both images.

## Task Commits

Each task was committed atomically:

1. **Task 1: Prod compose — core image, real worker service, file secrets** - `d818a30` (build)
2. **Task 2: Dev compose and .env.example** - `23ca05e` (build)
3. **Task 3: Operator scripts** - `a62ba42` (build)
4. **Task 4 fix: keep worker settings out of the core env file** - `85e4c56` (fix)

**Plan metadata:** this commit (docs)

## Files Created/Modified

- `deploy/docker-compose.prod.yml` - core target, worker service, file secrets
- `deploy/docker-compose.yml` - deleted (stale single-node file)
- `deploy/docker-compose.dev.yml` - core target; worker stays on the watch image
- `.env.example` - role `api|poller|orchestrator`, commented worker variables
- `.gitignore` - ignores `deploy/.env.worker`
- `scripts/lib/common.sh` - `MIRA_SECRETS_DIR` and a second compose env file
- `scripts/app/gen-secrets.sh` - no Cursor key; secret files and `.env.worker`
- `scripts/app/up.sh` - preflight for secret files and worker URL/models
- `scripts/app/build.sh` - builds both images via compose
- `scripts/root/setup-dirs.sh` - creates the secrets directory at mode 700
- `scripts/tools/scale-workers.sh` - comment names the worker image
- `scripts/tools/shell.sh` - default service remains `worker`
- `scripts/README.md` - two images and file secrets

## Decisions Made

- Worker token bytes are files under `${MIRA_BASE}/secrets`. `WORKER_LLM_BASE_URL` and `WORKER_MODELS` are in `deploy/.env.worker`. Core's `env_file` stays `deploy/.env` and does not receive those keys.
- The dev worker keeps `Dockerfile.dev` and `node --watch`. `WORKER_PROVIDER` interpolates `${WORKER_PROVIDER:-openai}` so an outside override still applies. The src bind mount stays.
- `shell.sh` defaults to `worker` because that service name exists next to `orchestrator`.
- Prod requires `WORKER_MODELS` even though INTERFACES §7 treats it as optional. The default provider is `openai`, which also requires `WORKER_LLM_BASE_URL`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical] Worker settings were leaking into core through env_file**

- **Found during:** Task 4 render
- **Issue:** `docker compose config` merges `env_file: .env` into api, poller, and orchestrator. Putting `WORKER_*` in `deploy/.env` (the plan's `:?` text) made those keys appear on core.
- **Fix:** `gen-secrets.sh` writes `deploy/.env.worker`. `compose()` passes it as a second `--env-file` for interpolation only. Core does not load it. `.gitignore` ignores the file.
- **Files modified:** `deploy/docker-compose.prod.yml`, `scripts/lib/common.sh`, `scripts/app/gen-secrets.sh`, `scripts/app/up.sh`, `scripts/README.md`, `.env.example`, `.gitignore`
- **Verification:** Render with a core env file that has GitLab and no `WORKER_*`, plus a worker env file that has the URL and models. Core had `DATABASE_URL` and `GITLAB_TOKEN` and no `WORKER_*` or `LLM_API_KEY`. Worker had `RABBIT_URL` and `WORKER_*`, secrets `worker_llm_api_key` and `worker_git_token`, and no `DATABASE_URL` or `GITLAB_TOKEN`.
- **Commit:** `85e4c56`

**2. [Plan action] `build.sh` and `setup-dirs.sh` were required by the task text and missing from the `<files>` tag**

- **Found during:** Task 3
- **Issue:** The action says to build both targets if `build.sh` exists, and to add `MIRA_SECRETS_DIR` to the setup dir list.
- **Fix:** Updated both scripts and included them in `a62ba42`.
- **Commit:** `a62ba42`

**Total deviations:** 2. **Impact:** The secret boundary holds. The extra scripts are the ones the action already named.

### Task 0 notes

Checks matched. `deploy/Dockerfile` has `AS core` and `AS worker`. `ROLE=worker was removed` is one match. Prod services were `api`, `poller`, `orchestrator` plus a commented worker stub (secret name `worker_llm_key`, replaced). Dev already had `api`, `orchestrator`, `poller`, and `worker`. An early search mentioned `deploy/proxychains.conf` and `deploy/cursor-agent-via-proxy.sh`; those files are not in `deploy/`. That was recorded and execution continued.

`CURSOR_API_KEY` was already absent from `.env.example`. The template now says `api|poller|orchestrator` and documents the worker variables.

## Authentication Gates

None.

## Verification

- `npm run typecheck`, `npm run lint`, and `npm test` exited 0 before each commit.
- Tests: 979 total, 978 pass, 1 skipped, 0 fail (same count on the baseline and on every pre-commit run).
- `bash -n` passed for the edited shell scripts.
- Render used a temp copy and temp env files. `deploy/.env` was not created or edited. The temp directory was deleted. `docker compose config` was read-only. The dev stack was not stopped.
- `CURSOR_API_KEY` and `cursor-agent` have no matches under `deploy/`, `scripts/`, or `.env.example`.
- `deploy/docker-compose.prod.yml` contains `target: core` and `target: worker`. `deploy/docker-compose.yml` is gone.

## Dirty tree left untouched

`package.json` still has an unstaged `type-fest` devDependency (`^6.0.3`). This plan did not edit `package.json` and did not stage `package-lock.json`. Also left unstaged: `docs/02-guides/local-development.md`, `docs/_ai/codebase-map.md`, `docs/_ai/tech-stack.md`, `eslint.config.mjs`, `scripts/lint/prefer-object-truthiness*`, `scripts/lint/run.mjs`, `scripts/lint/simplify-boolean-ternary.mjs`, `tsconfig.lint.json`, `.cursor/rules/graphify.mdc`, `src/shared/`.

## Deferred Issues

- Dev core services still use `env_file: ../.env`. A repo-root `.env` that contains `LLM_API_KEY` is injected into api, orchestrator, and poller in dev. Prod does not do that. The running dev stack depends on that env file, so it was left in place.
- `.gitlab-ci.yml` still checks `/opt/apps/mira-review-bot/docker-compose.yml` on the server. That path is not `deploy/docker-compose.yml`. CI was not edited.
- Docs that still name `docker-compose.yml` or `cursor-agent` belong to plan 04-03. That plan was not started.
- RM-04 was already complete in 04-01. Phase 0 was not marked complete. Worker `STATE.md` `current_phase` was not changed. The 04-03 checkbox stays open.

## Known Stubs

None. Empty secret files are created only when missing so the operator can fill them. `up.sh` refuses to start while they are empty.

## Threat Flags

None beyond the file secrets and `deploy/.env.worker` this plan adds. Token bytes are mode 600 under a mode 700 directory. The worker service has no `env_file`.

## Next Phase Readiness

Ready for core 04-03 (docs). Do not start it from this plan.

## Self-Check: PASSED

- `04-02-SUMMARY.md` written in this phase directory.
- Commits present: `d818a30`, `23ca05e`, `a62ba42`, `85e4c56`.
- `deploy/docker-compose.yml` is absent. Prod compose has both image targets. Render passed with no secret cross-leak.
