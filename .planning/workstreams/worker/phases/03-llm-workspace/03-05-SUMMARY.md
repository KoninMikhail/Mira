---
phase: 03-llm-workspace
plan: "05"
subsystem: worker-entrypoint
tags: [worker, config, openai, git, env-scrub]

requires:
  - phase: 03-llm-workspace
    provides: createOpenAiRunner and GitWorkspaceProvider from plans 03-03 and 03-04
provides:
  - Full WorkerConfig from INTERFACES.md §7, including provider, git, and prompt fields
  - Worker process wiring for an openai LlmRunner and a GitWorkspaceProvider
  - One child-process env scrub that runs before the delivery loop
affects: [04-review-handler, 08-cursor-adapter, 09-anthropic-adapter, 10-opencode-adapter]

tech-stack:
  added: []
  patterns:
    - "loadWorkerConfig checks forbidden vars, then required presence, then formats"
    - "Optional WorkerConfig fields are omitted when unset"
    - "main copies process.env once, then scrubs the live env before runWorkerLoop"

key-files:
  created:
    - src/entrypoints/worker/providers.test.ts
    - src/entrypoints/worker/child-env.ts
    - src/entrypoints/worker/child-env.test.ts
  modified:
    - src/config/worker.ts
    - src/config/worker.test.ts
    - src/entrypoints/worker/providers.ts
    - src/entrypoints/worker/main.ts
    - deploy/docker-compose.worker.yml

key-decisions:
  - "Anthropic without WORKER_LLM_BASE_URL omits llmBaseUrl. Config does not import the Phase 9 adapter default."
  - "disabledLlm and disabledWorkspaces stay exported for the Rabbit integration test. main.ts uses the factories."
  - "The startup log worker.env_scrubbed records removed names only."

patterns-established:
  - "Secret presence is isPresent on the raw env value, matching secretFromEnv. Text settings still trim."
  - "createLlmRunner and createWorkspaceProvider always pass the startup env into secretFromEnv."

requirements-completed: [LLM-05, WS-01, RUN-03]

duration: 11min
completed: 2026-12-16
---

# Phase 3 Plan 05: Worker Config and Provider Wiring Summary

**Worker config covers every INTERFACES §7 field, and the process starts an openai runner plus a git workspace after scrubbing its own env**

## Performance

- **Duration:** 11 min
- **Started:** 2026-12-16T07:41:55Z
- **Completed:** 2026-12-16T07:52:59Z
- **Tasks:** 4 (Task 0 was a precondition gate and produced no commit)
- **Files modified:** 8

## Accomplishments

- `loadWorkerConfig` returns `WorkerConfig` with provider, git, checkout, model, and prompt fields, and the Phase 2 transport errors stay first.
- `main.ts` builds `createOpenAiRunner` and `GitWorkspaceProvider`, sweeps stale workspaces, passes `allowedModels`, and calls `llm.close?.()` on shutdown.
- `scrubProcessEnv` deletes `WORKER_*`, `MIRA_*`, `RABBIT_*`, and the four ambient SDK key names before `runWorkerLoop`. A real child process does not see the canary key.

## Task Commits

Each task was committed atomically:

1. **Task 1: Full WorkerConfig** - `30c1e38` (feat)
2. **Task 2: Provider wiring** - `12d4207` (feat)
3. **Task 3: Env snapshot and child-process env scrub** - `61e1f92` (feat)

**Plan metadata:** pending docs commit for this summary.

## Files Created/Modified

- `src/config/worker.ts` - `WorkerConfig` and the §7 env rules
- `src/config/worker.test.ts` - Phase 2 cases kept; provider, git, and prompt cases added
- `src/entrypoints/worker/providers.ts` - `createLlmRunner` and `createWorkspaceProvider`
- `src/entrypoints/worker/providers.test.ts` - openai name, unwired providers, git instance, lazy key file
- `src/entrypoints/worker/main.ts` - snapshot, factories, sweep, scrub, shutdown close
- `src/entrypoints/worker/child-env.ts` - deny prefixes and exact SDK key names
- `src/entrypoints/worker/child-env.test.ts` - scrub list, second call, empty env, real child
- `deploy/docker-compose.worker.yml` - openai provider env, `/work` volume, documented compose command

## Decisions Made

- Unset optional fields are omitted (`mirrorCacheDir`, `opencodeProvider`, `mcpConfigPath`, `llmBaseUrl`, `healthPort`). An anthropic config without `WORKER_LLM_BASE_URL` is accepted and does not invent `https://api.anthropic.com`. That constant belongs to the Phase 9 adapter, which `src/config/worker.ts` must not import.
- `WORKER_LLM_API_KEY` / `WORKER_GIT_TOKEN` are presence checks on the raw value, the same rule as `secretFromEnv`. A missing file is not opened at startup.
- `disabledLlm` and `disabledWorkspaces` stay exported. `test/integration/worker-transport.test.ts` still imports them, and that file is outside this plan's `files_modified`. `main.ts` does not use them.
- Dev compose interpolates `LLM_BASE_URL`, `LLM_API_KEY`, and `GITLAB_TOKEN` into `WORKER_*` names. The container still has no `env_file`.

## Deviations from Plan

None - plan executed exactly as written.

## TDD Gate Compliance

Each task wrote a failing test, then the implementation, then one `feat` commit. The task `<done>` lines and PLAN-CONVENTIONS require that single commit, so there is no separate `test(03-05)` commit.

## Issues Encountered

- Task 3's `process.env` scan found a per-call read in `src/adapters/workspace/git/git-workspace.ts` (`gitEnv(process.env, ...)` inside `#run`). The plan says to stop and report that, and the file is outside `files_modified`. `gitEnv` copies only `GIT_ENV_ALLOWLIST`. Those names are not scrubbed. The git token comes from the `SecretSource` bound to the startup snapshot, and `spawn` receives the filtered env. Not changed.
- `secret.ts` mentions `process.env` only as the default argument of `envSecret` and `secretFromEnv`. Call sites in the worker pass the startup snapshot.

## Known Stubs

- `src/entrypoints/worker/providers.ts:69` `disabledLlm` — Phase 2 stand-in kept for the Rabbit integration test. `main.ts` uses `createLlmRunner`.
- `src/entrypoints/worker/providers.ts:78` `disabledWorkspaces` — same, for the integration test. `main.ts` uses `createWorkspaceProvider`.
- `src/entrypoints/worker/providers.ts:87` `emptyPrompts` — the plan keeps this catalog until Phase 4. `template()` throws.

## User Setup Required

None - no external service configuration required.

Dev compose for `worker-v2` now needs `LLM_BASE_URL`, `LLM_API_KEY`, and `GITLAB_TOKEN` in the repo-root `.env` that Compose interpolates. That file was not read or changed here.

## Next Phase Readiness

- Phase 3 plans are complete. The DeepSeek dry-run (text pong) stays recorded in `03-03-SUMMARY.md` (`852c3ac`).
- Phase 4 can register handlers on the wired runner, workspace, and scrubbed process.
- Follow-up before Phase 8 Task 0: pass the startup env into `GitWorkspaceProvider` so `#run` does not read `process.env`.

## Self-Check: PASSED

- Files listed under key-files exist on disk.
- Commits `30c1e38`, `12d4207`, and `61e1f92` are in `git log`.

---

*Phase: 03-llm-workspace*
*Completed: 2026-12-16*
