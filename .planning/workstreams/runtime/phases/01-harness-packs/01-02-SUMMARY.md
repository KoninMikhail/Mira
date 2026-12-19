---
phase: 01-harness-packs
plan: "02"
subsystem: worker
tags: [harness, worker, prompts, config]

requires:
  - phase: 01-harness-packs
    provides: pure buildHarnessCatalog and readHarnessTree, plus the built-in harness/ tree
provides:
  - Worker handlers and runtime read the pack chosen for the model
  - Worker config resolves MIRA_HARNESS_DIR and refuses the removed prompt and profile env vars
affects: [01-03, worker-image]

tech-stack:
  added: []
  patterns:
    - "HandlerContext.harness is the resolved pack; ExecuteDeps.harness is the catalog"
    - "readRules(maxBytes) cuts the combined rules text; 0 returns an empty string"

key-files:
  created: []
  modified:
    - src/worker/runtime/execute.ts
    - src/worker/handlers/review/handle-review.ts
    - src/worker/handlers/assistant-prompt.ts
    - src/config/worker.ts
    - src/entrypoints/worker/providers.ts
    - src/entrypoints/worker/main.ts

key-decisions:
  - "The rules cut stays on the combined rules text, as the git adapter already did"
  - "The OpenAI runner profile in the parity test stays; only the stack-profile catalog option is gone"

patterns-established:
  - "System strings are trimmed pack files; prompt bodies are used as read"
  - "promptRevision is the pack revision, not a template-plus-profile tag"

requirements-completed: [HAR-01, HAR-04, HAR-05, HAR-07]

duration: 15min
completed: 2026-12-18
---

# Phase 1 Plan 02: Worker harness packs Summary

**The worker reads system text, prompt templates, review settings, and the rules limit from the harness pack chosen for the model.**

## Performance

- **Duration:** 15 min
- **Started:** 2026-12-18T14:08:00Z
- **Completed:** 2026-12-18T14:23:00Z
- **Tasks:** 3 (Task 0 was a gate, no commit)
- **Files modified:** 36

## Accomplishments

- `readRules(maxBytes)` takes the limit from the caller. A limit of 0 returns `''`.
- `MIRA_HARNESS_DIR` resolves to `harness` when unset. `WORKER_PROMPTS_DIR` and `MIRA_PROFILES_DIR` throw `WorkerConfigError` with the spec text.
- Review and assistant handlers, `executeCommand`, and startup wiring use `HarnessPack` / `HarnessCatalog`. The fs prompt catalog and the system-string constants are deleted. `harness.loaded` is logged once after the catalog loads.

## Task Commits

1. **Task 1: Repository rules limit from the caller** - `96550a6` (refactor)
2. **Task 2: Worker config gets harnessDir** - `38a2864` (feat)
3. **Task 3: Switch the worker to harness packs** - `e8d8e0f` (feat)

**Plan metadata:** docs commit that adds this summary

## Files Created/Modified

- `src/worker/ports/workspace.ts` - `readRules(maxBytes)`
- `src/adapters/workspace/git/repo-rules.ts` - caller-supplied limit; `RULES_BUDGET` deleted
- `src/worker/runtime/handler.ts` - `harness: HarnessPack`
- `src/worker/runtime/execute.ts` - `harness.forModel(command.model)`
- `src/worker/handlers/review/handle-review.ts` - pack files, attempts, chunk budget, rules limit
- `src/worker/handlers/assistant-prompt.ts` - pack assistant prompt and system text
- `src/worker/shared/render-template.ts` - no `profile_guidance`
- `src/worker/testing/fakes.ts` - `testHarnessPack`, `FakeHarnessCatalog`, `lastRulesMaxBytes`
- `src/config/worker.ts` - `harnessDir`; removed prompt and profile dirs
- `src/entrypoints/worker/providers.ts` - `createHarnessCatalog`
- `src/entrypoints/worker/main.ts` - load the catalog and log `harness.loaded`
- Deleted: `src/worker/ports/prompts.ts`, `src/worker/shared/system-prompts.ts`, `src/adapters/prompts/`

## Tests added

Suite went from 1073 tests (1072 pass, 1 skipped) to 1072 (1071 pass, 1 skipped). The deleted fs prompt-catalog tests offset the new cases.

- `readRepoRules` cuts the combined text at `maxBytes` and returns `''` when `maxBytes` is 0.
- `loadWorkerConfig` resolves `MIRA_HARNESS_DIR` and throws the spec messages for `WORKER_PROMPTS_DIR` and `MIRA_PROFILES_DIR`. Whitespace-only `WORKER_PROMPTS_DIR` does not throw.
- Review: one attempt with an invalid reply makes one model call; `lastRulesMaxBytes` is the pack limit; system text is the pack file; `promptRevision` is `test@00000000`.
- Assistant: the user message starts with the pack `prompts/assistant.md` rendering and the system message is the pack system file.
- `executeCommand` returns the revision of the pack chosen for `command.model`.
- `createHarnessCatalog` on `harness/` has `defaultPack === 'default'`.
- `mrValues` keys do not include `profile_guidance`.

Removed with the old catalog: the stack-profile review case, `guidanceRevision`, and the system-string constant test (the 01-01 built-in harness test still checks those strings).

## Deviations from Plan

### Auto-fixed Issues

**1. [Interrupted Task 1] Committed the drafted rules-limit diff after checks**

- **Found during:** Task 0
- **Issue:** Check 2 was dirty and check 3 no longer matched `readRules(): Promise<string>`, because a previous executor had edited the Task 1 files and not committed them.
- **Fix:** Confirmed the diff matches Task 1 (caller-supplied `maxBytes`, `RULES_BUDGET` removed, callers pass `DEFAULT_REPO_RULES.maxBytes`). Did not revert. Checks were green, then commit `96550a6`.
- **Files modified:** the nine Task 1 paths
- **Commit:** `96550a6`

**2. [Rule 3 - Blocking] `providers.test.ts` needed `harnessDir` before Task 3**

- **Found during:** Task 2
- **Issue:** Adding required `WorkerConfig.harnessDir` made `baseConfig()` fail `exactOptionalPropertyTypes`.
- **Fix:** The helper sets `harnessDir: path.resolve('harness')` in the Task 2 commit. Task 3 then drops `promptsDir` and `profilesDir` from the same helper.
- **Files modified:** `src/entrypoints/worker/providers.test.ts`
- **Commit:** `38a2864`

**3. [Rule 3 - Blocking] Three tests outside `files_modified` still built the old prompt API**

- **Found during:** Task 3
- **Issue:** `handle-describe.test.ts`, `handle-reply.test.ts`, and `prompt.test.ts` still passed `prompts` or the old `renderReviewPrompt` arity. The suite does not compile without them. They are the same mechanical replacement the plan describes for every `FakePromptCatalog` and every `renderReviewPrompt` call.
- **Fix:** Handler contexts use `testHarnessPack`. `renderReviewPrompt` calls drop the guidance argument.
- **Files modified:** those three test files
- **Commit:** `e8d8e0f`

**4. [Plan wording] Parity keeps the OpenAI runner profile**

- **Found during:** Task 3
- **Issue:** The plan says to delete `profile: 'generic'` in the parity test. That value is `createOpenAiRunner`'s provider profile. `WORKER_OPENAI_PROFILE` stays until Phase 3. The catalog `profiles:` option is what the stack-profile removal deletes.
- **Fix:** Removed the catalog `profiles` option and passed the pack. Left `profile: 'generic'` on the runner. All four parity cases passed, so the missing profile section did not change the golden output.
- **Files modified:** `src/entrypoints/parity/review-parity.test.ts`
- **Commit:** `e8d8e0f`

### Left as residual grep hits

`rg profile_guidance|promptsDir|profilesDir` still matches:

- Negative assertions that the plan and 01-01 require (`render-template.test.ts`, `builtin-harness.test.ts`).
- Core and operator profile code Phase 2 still owns (`src/entrypoints/main.ts`, `src/config/profiles.ts`, `src/adapters/operator/policy-harness.ts`).

`policy.contextBudget` and `policy.profile` have no match under `src/worker` or `src/entrypoints/worker`.

## Follow-ups for 01-03

- Worker image: copy `harness/` to `/app/harness` and stop copying `/app/prompts` and `/app/profiles` in the worker stage. Leave the core image stage unchanged. `deploy/Dockerfile` still has `COPY prompts` and `COPY profiles` in both stages.
- Dev compose: the worker should see `./harness` without an image rebuild.
- its row in ` are not written yet.
- Task 0 for 01-03: `createHarnessCatalog` is in `src/entrypoints/worker/main.ts`, and `src/adapters/prompts` is gone.

## Self-Check: PASSED

- Task commits on `main`: `96550a6`, `38a2864`, `e8d8e0f`.
- `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` exited 0 before `e8d8e0f`.
- Deletions in `e8d8e0f` are the prompt catalog and `system-prompts.ts` only.
- `.planning/workstreams/core/config.json` is still untracked.
