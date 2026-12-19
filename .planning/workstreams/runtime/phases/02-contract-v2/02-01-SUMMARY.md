---
phase: 02-contract-v2
plan: "01"
subsystem: contracts
tags: [contract, schema, policy, harness]

requires:
  - phase: 01-harness-packs
    provides: worker harness packs and a worker image that copies harness/
provides:
  - Worker schema version 2; schemaVersion 1 is rejected as unsupported-version
  - PolicySnapshot is locale, strictness, ignoredGlobs, maxFindings
  - Worker results carry harnessRevision; core logs review.harness
  - A policy file with context_budget or contextBudget fails at load
affects: [02-02, 02-03]

tech-stack:
  added: []
  patterns:
    - "ContextBudget and ContextBudgetEstimate live in src/worker/ports/harness.ts"
    - "profile stays on ProjectPolicy and is not copied onto the snapshot"

key-files:
  created: []
  modified:
    - src/contracts/worker/envelope.ts
    - src/contracts/worker/context.ts
    - src/contracts/worker/codec.ts
    - src/contracts/worker/results.ts
    - src/config/policy-config.ts
    - src/core/policy/types.ts
    - src/core/dispatch/build-command.ts
    - src/core/orchestrator/handle-result.ts
    - src/worker/ports/harness.ts

key-decisions:
  - "Removed policy keys fail at load with the existing config. path prefix"
  - "Task 0 accepts two createHarnessCatalog matches (import and call)"

patterns-established:
  - "Unknown snapshot keys, including profile and contextBudget, are dropped on decode"

requirements-completed: [CON-01, CON-03, CON-04]

duration: 12min
completed: 2026-12-18
---

# Phase 2 Plan 01: Contract v2 Summary

**The worker wire contract is schema v2: the snapshot drops the context budget and the stack profile, results carry harnessRevision, and a policy file that still sets a context budget fails at load.**

## Performance

- **Duration:** 12 min
- **Started:** 2026-12-18T14:32:00Z
- **Completed:** 2026-12-18T14:44:09Z
- **Tasks:** 2 (Task 0 was a gate, no commit)
- **Files modified:** 43 across the two commits

## Accomplishments

- `WORKER_SCHEMA_VERSION` is 2. Decoding a message with `schemaVersion` 1 throws `ContractError` code `unsupported-version`.
- `PolicySnapshot` is exactly `locale`, `strictness`, `ignoredGlobs`, `maxFindings`. A stray `policy.profile` or `policy.contextBudget` is ignored.
- `ContextBudget` and `ContextBudgetEstimate` moved to `src/worker/ports/harness.ts`. Core policy no longer has `contextBudget`. `profile` stays on `ProjectPolicy`.
- `parsePartialProjectPolicy` rejects `context_budget` and `contextBudget`. The full errors are `config.defaults.context_budget: removed; the review budget now lives in the worker harness pack (review.maxChunkTokens)` and `config.projects.group/app.contextBudget: removed;...` (same message). The `config.` prefix is how `parsePolicyConfig` already builds paths.
- Results use `harnessRevision`. On a successful review with a review key, core logs `review.harness` with `command_id`, `model`, and `harness_revision`. `worker.prompt_revision_mismatch` is gone.
- `deploy/config.example.yml` no longer has a `context_budget` block.

## Task Commits

1. **Task 1: Schema v2 without contextBudget and profile in the snapshot** - `ee78400` (feat)
2. **Task 2: Rename promptRevision to harnessRevision** - `6d46a05` (feat)

**Plan metadata:** docs commit that adds this summary

## Files Created/Modified

- `src/contracts/worker/envelope.ts` - `WORKER_SCHEMA_VERSION = 2`
- `src/contracts/worker/context.ts` - snapshot without budget or profile; budget types deleted
- `src/contracts/worker/validate.ts` - `ESTIMATES` removed
- `src/contracts/worker/codec.ts` - `readPolicy` reads four fields; results read `harnessRevision`
- `src/contracts/worker/results.ts` - `harnessRevision` with the pack@sha8 comment
- `src/contracts/worker/fixtures.ts` - schema 2, no budget, `default@12345678` and `default@87654321`
- `src/worker/ports/harness.ts` - budget types
- `src/worker/harness/manifest.ts`, `src/worker/handlers/review/partition.ts` - import those types from the worker ports
- `src/worker/runtime/execute.ts`, `src/worker/runtime/worker-loop.ts` - `WORKER_SCHEMA_VERSION` and `harnessRevision`
- `src/worker/runtime/handler.ts` and the review, describe, reply, and assistant handlers - `harnessRevision`
- `src/core/policy/types.ts`, `defaults.ts`, `merge.ts`, `index.ts` - `contextBudget` and `mergeContextBudget` removed
- `src/core/dispatch/build-command.ts` - snapshot is four fields; `profile` is not copied
- `src/config/policy-config.ts` - removed keys fail; `parseContextBudget` deleted
- `src/adapters/operator/policy-harness.ts` - `serializeProject` no longer writes `context_budget`
- `src/core/orchestrator/handle-result.ts` - `review.harness` info log
- Tests and `deploy/config.example.yml` updated with the contract

## Tests added

- `decodeCommand drops policy.profile and policy.contextBudget` checks the decoded policy keys.
- `parsePolicyConfig rejects a context budget` checks both key spellings and both paths.
- The unknown `policy.contextBudget.estimate` rejection case was removed because that field is no longer read.
- `a succeeded review logs the harness revision` replaces the prompt-revision mismatch warning test.

Suite after both commits: 1073 tests, 1072 pass, 1 skipped. `npm run typecheck`, `npm run lint`, and `npm test` exited 0 before each commit. Task 2 also ran `npm run build` (exit 0).

## Deviations from Plan

### Auto-fixed Issues

**1. [Task 0 count] `createHarnessCatalog` matches twice**

- **Found during:** Task 0
- **Issue:** The plan expected one `rg` match for `createHarnessCatalog` in `src/entrypoints/worker/main.ts`.
- **Fix:** None in code. The accepted proof is the import (line 23) and the call (line 60). `rg -n "policy.contextBudget" src/worker` had no match. `main.ts` was not edited.
- **Files modified:** none
- **Commit:** none

**2. [Rule 1 - Bug] Keep the schema version literal on the decoded command**

- **Found during:** Task 1
- **Issue:** `schemaVersion: WORKER_SCHEMA_VERSION` widens to `number` inside an unannotated object, so it is not assignable to `WorkerSchemaVersion` (`2`).
- **Fix:** The command shell uses `WORKER_SCHEMA_VERSION as typeof WORKER_SCHEMA_VERSION`. The constant stays the single source of the version.
- **Files modified:** `src/contracts/worker/codec.ts`
- **Commit:** `ee78400`

**3. [Rule 3 - Blocking] Delete the unused number parser**

- **Found during:** Task 1
- **Issue:** `expectNumber` existed only for `parseContextBudget`. Leaving it failed lint as unused.
- **Fix:** Deleted `expectNumber` with `parseContextBudget` and `ESTIMATE_VALUES`.
- **Files modified:** `src/config/policy-config.ts`
- **Commit:** `ee78400`

**4. [Rule 1 - Bug] The snapshot test still required `profile`**

- **Found during:** Task 1
- **Issue:** `buildCommand keeps a stack profile on the policy snapshot` asserted `command.policy.profile === 'node'`. The snapshot no longer has `profile`.
- **Fix:** The test now asserts the snapshot does not have `profile`. `ProjectPolicy.profile` is unchanged.
- **Files modified:** `src/core/dispatch/build-command.test.ts`
- **Commit:** `ee78400`

**5. [Rule 3 - Blocking] Single-statement `if` has no braces**

- **Found during:** Task 2
- **Issue:** oxlint `curly` rejects braces around the only statement in `if (isPresent(reviewKey))`.
- **Fix:** The `review.harness` log stays inside that `if` and the braces are omitted.
- **Files modified:** `src/core/orchestrator/handle-result.ts`
- **Commit:** `6d46a05`

## Verification notes

- `graphify-out/graph.json` is missing, so `graphify query` and `graphify update` were skipped.
- Error paths use the parser's real prefix (`config.defaults`, `config.projects.group/app`), not the shorter `defaults` / `projects.group/app` wording in the plan's test sketch. The message after the colon matches 02-SPEC.
- `rg "schemaVersion: 1"` has no match. The rejection case assigns `draft.schemaVersion = 1`.
- `profile` is still parsed, merged, and serialized. It is only absent from the worker snapshot.
- Before these commits, `main` moved from `2746789` to `44ff655` (`docs(agents): move the memory bank into .agents`). Phase 1 was not redone.

## Follow-ups for 02-02

- Operator MCP still exposes harness read/write. 02-02 removes those tools. Policy tools stay.
- `ProjectPolicy.profile` and `serializeProject`'s `profile` write stay until 02-03. Do not delete them in 02-02.
- Core still loads `prompts/` and `profiles/`, and the review key is still `review.v4`. 02-03 switches the key to `review.v5` and drops those directories.
- `ContextBudget` for chunking now comes from the worker pack (`review.maxChunkTokens`), not from the command snapshot.

## Self-Check: PASSED

- Task commits on `main`: `ee78400`, `6d46a05`.
- `WORKER_SCHEMA_VERSION` is 2. `promptRevision` and `prompt_revision` have no match under `src` or `test`.
- The decision record was removed when the ADR log was cleared on 2026-12-19.
- `.planning/workstreams/core/config.json` is still untracked.
