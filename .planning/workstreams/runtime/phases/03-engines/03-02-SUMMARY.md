---
phase: 03-engines
plan: "02"
subsystem: worker
tags: [engine, params, deepseek, deploy]

requires:
  - phase: 03-engines
    provides: pack engines and params, startup and per-command fit checks (03-01)
provides:
  - WORKER_ENGINE selects the runner through ENGINE_FACTORIES
  - OpenAI and Anthropic spread pack params and reject reserved keys
  - built-in deepseek pack for deepseek-flash and deepseek-v4-pro
affects: [04-01]

tech-stack:
  added: []
  patterns:
    - "One factory map builds the runner; removed env names fail startup"
    - "Pack params are spread into the request body; keys the runner sets are reserved"

key-files:
  created:
    - harness/deepseek/pack.yml
    - src/adapters/llm/openai/params.test.ts
  modified:
    - src/config/worker.ts
    - src/entrypoints/worker/providers.ts
    - src/adapters/llm/openai/openai-runner.ts
    - src/adapters/llm/anthropic/anthropic-runner.ts
    - harness/harness.yml
    - deploy/docker-compose.dev.yml
    - deploy/docker-compose.prod.yml
    - scripts/app/gen-secrets.sh

key-decisions:
  - "WORKER_ENGINE is the only engine switch; WORKER_PROVIDER and a non-empty WORKER_OPENAI_PROFILE refuse startup"
  - "finish_reason length is a truncated error for every OpenAI model"
  - "DeepSeek thinking, reasoning_effort, and max_tokens live in the built-in deepseek pack"

patterns-established:
  - "ENGINE_FACTORIES is a complete map of WorkerEngine"
  - "validateParams reports the first reserved key in a fixed order"

requirements-completed: [ENG-01, ENG-02, ENG-04]

duration: 12min
completed: 2026-12-18
---

# Phase 3 Plan 02: Engine factory and pack params Summary

**`WORKER_ENGINE` builds the runner from one factory map. OpenAI and Anthropic send harness pack params, and the old DeepSeek profile is the built-in `deepseek` pack.**

## Performance

- **Duration:** 12 min
- **Started:** 2026-12-18T15:23:00Z
- **Completed:** 2026-12-18T15:35:07Z
- **Tasks:** 2 (Task 0 was a gate, no commit)
- **Files modified:** 19

## Accomplishments

- `WORKER_ENGINE` is required and must be `openai`, `anthropic`, `cursor`, or `opencode`. `WORKER_PROVIDER` and a non-empty `WORKER_OPENAI_PROFILE` stop the worker with the 03-SPEC messages. Base URL and OpenCode messages say `for engine`.
- `ENGINE_FACTORIES` builds the four runners. The OpenAI runner has no profile. `finish_reason: length` is `truncated` for every model.
- OpenAI and Anthropic spread `task.params` into the request body. `validateParams` rejects the keys the runner sets, first match in the spec order.
- `harness/deepseek/pack.yml` extends `default`, supports `openai`, and sends thinking, `reasoning_effort: high`, and `max_tokens: 65536`. `harness.yml` routes `deepseek-flash` and `deepseek-v4-pro` to it.
- Dev and prod Compose and `scripts/app/gen-secrets.sh` use `WORKER_ENGINE` and no longer set `WORKER_OPENAI_PROFILE`.

## Task Commits

1. **Task 1: WORKER_ENGINE and the factory map** - `5c8a07b` (feat)
2. **Task 2: Pack params in the OpenAI and Anthropic runners; the deepseek pack** - `855f57f` (feat)

**Plan metadata:** docs commit that adds this summary

## Files Created/Modified

- `src/config/worker.ts` - `WorkerEngine`, `readEngine`, removed-env errors, no `openAiProfile`
- `src/config/worker.test.ts` - `WORKER_ENGINE` and the two removed-env cases
- `src/entrypoints/worker/providers.ts` - `ENGINE_FACTORIES` and `createLlmRunner`
- `src/entrypoints/worker/providers.test.ts` - factory key list; `engine` on the config literal
- `src/adapters/llm/openai/openai-runner.ts` - no profile; params spread; `validateParams`; always-truncated length
- `src/adapters/llm/openai/openai-runner.test.ts` - calls without `profile`
- `src/adapters/llm/openai/index.ts` - drop DeepSeek and profile exports
- `src/adapters/llm/openai/deepseek.test.ts` - deleted
- `src/adapters/llm/openai/params.test.ts` - body, truncation, reserved keys
- `src/adapters/llm/anthropic/anthropic-runner.ts` - params spread after the default `max_tokens`; `validateParams`
- `src/adapters/llm/anthropic/anthropic-runner.test.ts` - params override and reserved `system`
- `src/entrypoints/parity/review-parity.test.ts` - drop the removed `profile` option
- `harness/deepseek/pack.yml` - built-in DeepSeek params
- `harness/harness.yml` - model routes
- `src/entrypoints/worker/builtin-harness.test.ts` - both official models resolve to the pack
- `deploy/docker-compose.dev.yml` - `WORKER_ENGINE`
- `deploy/docker-compose.prod.yml` - `WORKER_ENGINE`
- `scripts/app/gen-secrets.sh` - `WORKER_ENGINE`

## Tests added

9 tests in Task 2. Suite went 1085 (Task 0) → 1070 after deleting `deepseek.test.ts` → 1079 (1078 pass, 1 skipped).

- OpenAI: `temperature: 0.1` is on the body with `model` and `messages`; thinking params sit beside `response_format`; no params leaves keys `messages` and `model`; `finish_reason: length` on `gpt-test` is `truncated`; reserved keys report `"<key>" is set by the worker` with `model` before `messages`.
- Anthropic: no params keeps `ANTHROPIC_MAX_TOKENS`; `max_tokens: 1000` and `temperature: 0.2` win; `system` is reserved; `max_tokens` is accepted.
- Built-in harness: `deepseek-flash` and `deepseek-v4-pro` resolve to pack `deepseek` with `engines: ['openai']`, the thinking params, and the default pack's four system files.

`npm run typecheck`, `npm run lint`, and `npm test` exited 0 before each task commit. Task 2 also ran `npm run build` (exit 0). `rg` for `WORKER_PROVIDER|WORKER_OPENAI_PROFILE|openAiProfile|DEEPSEEK_|OpenAiProfile|\.provider\b` under `src`, `deploy`, and `scripts` matches only the two error messages, their tests, and `options.provider` in `opencode-runner.ts`.

## Decisions Made

- The engine name on the config is `engine`. The OpenCode adapter still takes `options.provider` as the OpenCode provider id.
- `Array.prototype.sort` orders factory keys `anthropic`, `cursor`, `openai`, `opencode`.
- An empty `WORKER_OPENAI_PROFILE` is absent after trim and does not throw.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Dropped `profile` from the parity runner call**

- **Found during:** Task 1
- **Issue:** `src/entrypoints/parity/review-parity.test.ts` is outside `files_modified` and still passed `profile: 'generic'` to `createOpenAiRunner`. Typecheck: `TS2353` `profile` does not exist on `OpenAiRunnerOptions`.
- **Fix:** Deleted that property only. The rest of the file is unchanged.
- **Files modified:** `src/entrypoints/parity/review-parity.test.ts`
- **Commit:** `5c8a07b`

**2. [Rule 1 - Bug] Factory key expectation matched lexicographic sort**

- **Found during:** Task 1
- **Issue:** The plan expected `['anthropic', 'cursor', 'opencode', 'openai']`. `Object.keys(...).sort()` places `openai` before `opencode`.
- **Fix:** The assertion expects `['anthropic', 'cursor', 'openai', 'opencode']`.
- **Files modified:** `src/entrypoints/worker/providers.test.ts`
- **Commit:** `5c8a07b`

## Verification notes

- Task 0 passed: one `export function assertHarnessFitsEngine`, two `assertHarnessFitsEngine` matches in `src/entrypoints/worker/main.ts` (import and call), `WORKER_PROVIDER` and `profileExtras` still present, and typecheck, lint, and test exited 0 (1085 tests, 1084 pass, 1 skipped).
- `graphify-out/graph.json` was missing. Graphify was not run.
- `9a94a64`, `e0e93e2`, `5dd54f5`, and `fa907d7` (`docs(agents)`) landed on `main` during this plan. They were not reverted and not restaged.
- `.planning/workstreams/core/config.json` is still untracked. `src/zz-hook-probe.test.ts` did not appear.
- Deleting `src/adapters/llm/openai/deepseek.test.ts` in Task 1 was the plan. No other tracked file was deleted.

## Follow-ups for 04-01

- `WorkerEngine` and `ENGINE_FACTORIES` are a complete map of `openai`, `anthropic`, `cursor`, and `opencode`. Adding `cli` means the union, the map, and the sorted-keys test. Lexicographic order with `cli` is `anthropic`, `cli`, `cursor`, `openai`, `opencode`.
- The built-in `deepseek` pack is routed and has params, and `engines: [openai]`. A `cli` worker skips it at startup. The default pack still has no `engines` and empty params.
- Task 0 of 04-01 can treat `ENGINE_FACTORIES` and `harness/deepseek/pack.yml` as present.
- `createOpenAiRunner` no longer accepts `profile`.

## Self-Check: PASSED

- Task commits on `main`: `5c8a07b`, `855f57f`.
- `harness/deepseek/pack.yml` and `src/adapters/llm/openai/params.test.ts` exist. `src/adapters/llm/openai/deepseek.test.ts` is deleted.
- `.planning/workstreams/core/config.json` is still untracked.
