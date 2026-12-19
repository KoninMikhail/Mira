---
phase: 03-engines
plan: "01"
subsystem: worker
tags: [harness, engines, params, revision]

requires:
  - phase: 02-contract-v2
    provides: worker schema v2 and no stack profiles (02-03)
provides:
  - pack.yml accepts engines and params with the 03-SPEC errors
  - params merge along extends; engines come from the nearest pack that sets them
  - startup and per-command checks that a routed pack fits the worker engine
  - handlers copy non-empty pack params onto LlmTask
affects: [03-02]

tech-stack:
  added: []
  patterns:
    - "engines absent means any engine; a listed pack is skipped by other engines"
    - "Startup checks routed packs only; a model-specific mismatch fails the command"

key-files:
  created:
    - src/worker/harness/check-engine.ts
    - src/worker/harness/check-engine.test.ts
  modified:
    - src/worker/ports/harness.ts
    - src/worker/ports/llm.ts
    - src/worker/harness/defaults.ts
    - src/worker/harness/manifest.ts
    - src/worker/harness/revision.ts
    - src/worker/harness/build-catalog.ts
    - src/worker/harness/index.ts
    - src/worker/testing/fakes.ts
    - src/worker/runtime/execute.ts
    - src/worker/handlers/review/handle-review.ts
    - src/worker/handlers/assistant-prompt.ts
    - src/entrypoints/worker/main.ts

key-decisions:
  - "A pack omits engines when no pack in the chain sets it, so Object.hasOwn is false"
  - "validateParams stays a method on EngineInfo and LlmRunner; oxlint did not flag unbound-method"

patterns-established:
  - "assertHarnessFitsEngine runs once after the harness catalog is loaded"
  - "blockedFailure rejects an unsupported pack before the handler and before any model call"

requirements-completed: [ENG-02, ENG-03]

duration: 11min
completed: 2026-12-18
---

# Phase 3 Plan 01: Engines and params on packs Summary

**Packs declare `engines` and `params`. The worker checks every routed pack at startup and rejects a command whose pack does not support the engine, without calling the model.**

## Performance

- **Duration:** 11 min
- **Started:** 2026-12-18T15:10:00Z
- **Completed:** 2026-12-18T15:21:35Z
- **Tasks:** 2 (Task 0 was a gate, no commit)
- **Files modified:** 20

## Accomplishments

- `pack.yml` accepts `engines` (non-empty engine names, duplicates dropped) and `params` (a mapping). Error texts match 03-SPEC, including the `harness: ` prefix.
- `params` merge root-to-child with `Object.assign`; a `null` value drops the key. `engines` come from the nearest pack that sets them. Both fields change `packRevision`.
- `HarnessCatalog.routed()` is the default pack plus packs named in `harness.yml` `models`, unique and sorted.
- `assertHarnessFitsEngine` refuses startup when the default pack does not support the engine, or when a routed pack that supports the engine has params the engine rejects. A base pack used only through `extends` is not checked.
- A command routed to an unsupported pack fails `invalid-command` / `model` with `harness pack "<name>" does not support engine "<engine>"` and makes no model call.
- Review and assistant handlers set `LlmTask.params` only when the resolved pack params are non-empty. `harness.loaded` logs `engine`.

## Task Commits

1. **Task 1: engines and params in the harness format** - `998f7b4` (feat)
2. **Task 2: Enforce engines at startup and per command; pass params to the runner** - `ba84ce4` (feat)

**Plan metadata:** docs commit that adds this summary

## Files Created/Modified

- `src/worker/ports/harness.ts` - `HarnessPack.engines`, `HarnessPack.params`, `HarnessCatalog.routed()`
- `src/worker/ports/llm.ts` - `LlmTask.params`, `LlmRunner.validateParams`
- `src/worker/harness/defaults.ts` - `ENGINE_NAME_PATTERN`
- `src/worker/harness/manifest.ts` - parse `engines` and `params`; `PACK_KEYS` includes both
- `src/worker/harness/revision.ts` - hash `engines` and `params`
- `src/worker/harness/build-catalog.ts` - merge along `extends`; `routed()`
- `src/worker/harness/check-engine.ts` - `packSupportsEngine`, `assertHarnessFitsEngine`
- `src/worker/harness/index.ts` - export the pattern and the engine checks
- `src/worker/testing/fakes.ts` - optional `engines`, default `params: {}`, `routed()` returns `packs()`
- `src/worker/runtime/execute.ts` - per-command engine check after the model allowlist
- `src/worker/handlers/review/handle-review.ts` - copy non-empty params onto the task
- `src/worker/handlers/assistant-prompt.ts` - same
- `src/entrypoints/worker/main.ts` - `assertHarnessFitsEngine` after load; log `engine`
- Tests next to each of those modules

## Tests added

24 tests (suite 1061 → 1085; 1084 pass, 1 skipped).

- Manifest: unique engines, empty and non-list engines, bad engine names (`"Open AI"` and `3`), params mapping, params that are not a mapping.
- Revision: `engines: ['openai']` and `params: { a: 1 }` each change the hash versus `engines: undefined` and `params: {}`.
- Catalog: params merge with `null` removal, nearest `engines`, omitted `engines` plus empty `params`, `routed()` is `['default', 'gpt']` when `base` is not routed.
- Engine fit: support when `engines` is absent or lists the name; default-pack mismatch; params with no `validateParams`; a `validateParams` problem; `validateParams` returning undefined; a routed pack for another engine is skipped; an unrouted base pack with params is not checked.
- Execute: model `claude` on a pack `engines: ['anthropic']` with runner `fake` fails `invalid-command` / `model` and `llm.tasks.length === 0`.
- Review and assistant: `params: { temperature: 0.1 }` is on the task; the default pack leaves `params` off the task.

`npm run typecheck`, `npm run lint`, `npm test` exited 0 before each task commit. Task 2 also ran `npm run build` (exit 0). `rg -n "node:fs|from 'yaml'" src/worker/harness` has no match.

## Decisions Made

- `HarnessPack.engines` is optional and is set only when some pack in the chain lists engines. `params` is always present and is `{}` when none were set.
- `FakeHarnessCatalog.routed()` returns every pack the fake knows. Tests that need "not routed" use `buildHarnessCatalog`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Lint] oxlint rejects `() => undefined`**

- **Found during:** Task 2
- **Issue:** `unicorn(no-useless-undefined)` errors on `validateParams: () => undefined`. An empty `return` then hits `no-useless-return`.
- **Fix:** The test binds `const problem: string | undefined = undefined` and returns `problem`. The function still returns undefined, so the pack is accepted.
- **Files modified:** `src/worker/harness/check-engine.test.ts`
- **Commit:** `ba84ce4`

`validateParams` stayed a method. `typescript/unbound-method` did not fire, so `EngineInfo` and `LlmRunner` were not changed to a property.

## Verification notes

- Task 0 passed: one `WORKER_SCHEMA_VERSION = 2`, `git ls-files prompts profiles` empty, `PACK_KEYS` was `'extends', 'review', 'repoRules'`, one `resolvePack`, and typecheck, lint, and test exited 0 (1061 tests, 1060 pass, 1 skipped).
- One `npm test` during Task 1 failed only in an untracked `src/zz-hook-probe.test.ts` (`2 !== 3`). The file was gone on the next look. The retry passed. It was not committed.
- `graphify-out/graph.json` appeared mid-run. This plan did not query or update the graph and did not commit `graphify-out/` or `.agents/`. `AGENTS.md` was not rewritten by this plan.
- `c85dacb` and `3abc2fa` (agents hook and skills) landed on `main` between the two task commits. They were not reverted and not restaged.
- `createHarnessCatalog` is still the import and the call in `main.ts`.
- The worker image still copies `harness/`. This plan did not touch it.
- `.planning/workstreams/core/config.json` is still untracked.

## Follow-ups for 03-02

- Runners do not read `LlmTask.params` yet. Handlers already set the field when the pack params are non-empty.
- `assertHarnessFitsEngine(harness, llm)` runs at startup. An engine without `validateParams` rejects every routed pack that has params (`params are set, but engine "<name>" takes none`). The built-in `deepseek` pack has params, so the OpenAI runner needs `validateParams` in the same change or the worker will not start.
- Reserved-key checks (`"model" is set by the worker` and the rest) belong on the runners, not in the harness. The harness prefixes that text with `pack "<name>": params: `.
- `WORKER_ENGINE`, the factory map, `WORKER_PROVIDER` / `WORKER_OPENAI_PROFILE` errors, and the deploy renames are still 03-02. This plan did not edit `src/config/worker.ts` or `deploy/`.
- `FakeHarnessCatalog.routed()` is not the `harness.yml` routed set. Use `buildHarnessCatalog` when a test must leave a pack unchecked.

## Self-Check: PASSED

- Task commits on `main`: `998f7b4`, `ba84ce4`.
- `src/worker/harness/check-engine.ts` exists. `PACK_KEYS` includes `engines` and `params`.
- `.planning/workstreams/core/config.json` is still untracked.
