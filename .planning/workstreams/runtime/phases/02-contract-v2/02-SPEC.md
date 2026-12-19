# Phase 2 spec: contract v2 and a harness-agnostic core

**Requirements:** CON-01 … CON-05, HAR-07 (core part). **Depends on:** Phase 1 done.

## Goal

Core stops knowing about prompts, stack profiles, and the context budget. The worker wire contract moves to `schemaVersion: 2` without `policy.profile` and `policy.contextBudget`, and the result field `promptRevision` becomes `harnessRevision`. Operator MCP stops editing prompt files. The `prompts/` and `profiles/` directories are deleted.

## Decisions taken in this spec

1. **No dual-version window.** Core and worker images are released together. A v1 message is rejected with `unsupported-version`. Upgrade procedure (Phase 5 documents it): stop core, let workers drain the command queue, deploy both images, start them.
2. **Review key.** `promptVersion` in the review key becomes the constant `review.v5` plus the existing CI suffix (`foldCiIntoPromptVersion`). Changing the constant re-reviews a head SHA once on its next event; that is accepted. Changing a mounted harness does not re-review by itself (see REQUIREMENTS "Future").
3. **Removed policy keys are errors**, not warnings, so an operator learns at startup, not from silent behavior changes.
4. **Operator MCP keeps policy tools only.** The classes keep their names (`PolicyHarnessEditor`, `FilePolicyHarnessEditor`); renaming is listed under "Future" to keep this phase small.
5. **Budget types move to the worker.** `ContextBudget` and `ContextBudgetEstimate` leave `src/contracts/worker` and live in `src/worker/ports/harness.ts`.

## Interfaces

### Contract `src/contracts/worker/`

| File | Change |
| --- | --- |
| `envelope.ts` | `WORKER_SCHEMA_VERSION = 2` |
| `context.ts` | delete `ContextBudgetEstimate` and `ContextBudget`; `PolicySnapshot` loses `contextBudget` and `profile` |
| `validate.ts` | delete `ESTIMATES` and the `ContextBudgetEstimate` import |
| `codec.ts` | `readPolicy` reads only `locale`, `strictness`, `ignoredGlobs`, `maxFindings` (unknown keys are dropped as today, so a stray `profile` is ignored); `schemaVersion: WORKER_SCHEMA_VERSION as 1` → `schemaVersion: WORKER_SCHEMA_VERSION`; `readResult` reads `harnessRevision: reqString(record, 'harnessRevision', '')` |
| `results.ts` | `promptRevision: string` → `harnessRevision: string` with doc `/** `<pack>@<sha8>` of the worker harness pack; empty when no prompt was rendered. */` |
| `fixtures.ts` | `schemaVersion: 2`; no `contextBudget`; `harnessRevision: 'default@12345678'` (review) and `'default@87654321'` (assistant results) |
| `index.ts` | stop exporting the deleted types |

After the change: `PolicySnapshot = { locale; strictness; ignoredGlobs; maxFindings }`.

### Worker

| File | Change |
| --- | --- |
| `src/worker/ports/harness.ts` | add `export type ContextBudgetEstimate = 'bytes' \| 'tokenizer';` and `export interface ContextBudget { maxChunkTokens: number; estimate: ContextBudgetEstimate; }`; drop the contracts import |
| `src/worker/harness/manifest.ts`, `src/worker/handlers/review/partition.ts` | import those types from the worker ports |
| `src/worker/runtime/execute.ts`, `src/worker/runtime/worker-loop.ts` | `schemaVersion: 1 as const` → `schemaVersion: WORKER_SCHEMA_VERSION`; result field `promptRevision` → `harnessRevision` |
| `HandlerOutput` (`src/worker/runtime/handler.ts`) and every handler | `promptRevision` → `harnessRevision` |

### Core

| File | Change |
| --- | --- |
| `src/core/policy/types.ts` | `ProjectPolicy` loses `contextBudget` (02-01) and `profile` (02-03); stop re-exporting `ContextBudget`, `ContextBudgetEstimate` |
| `src/core/policy/defaults.ts`, `merge.ts`, `index.ts` | same fields removed; `mergeContextBudget` deleted |
| `src/core/dispatch/build-command.ts` | `policySnapshot` returns `{ locale, strictness, ignoredGlobs, maxFindings }` only |
| `src/core/orchestrator/handle-result.ts` | the `worker.prompt_revision_mismatch` block is replaced by `deps.logger.info('review.harness', { command_id: record.commandId, model: result.model, harness_revision: result.harnessRevision });` (only when `reviewKey` is present, before `publish`) |
| `src/core/orchestrator/pipeline.ts` | delete `resolveGuidanceVersion` from deps and the guidance join; `promptVersion` is `deps.promptVersion` |
| `src/entrypoints/main.ts` | `PROMPT_VERSION = 'review.v4'` → `REVIEW_KEY_VERSION = 'review.v5'`; delete profile loading, `reloadProfiles`, `guidanceVersion`, `DEFAULT_PROFILES_DIR`, the `harnessFingerprint` import; `createHarnessEditor(livePolicy)` |
| `src/config/profiles.ts` (+ test) | deleted; `src/config/index.ts` drops its exports |
| `src/core/operator/fingerprint.ts` | deleted with its export in `src/core/operator/index.ts` (02-03, after `main.ts` stops using it) |

### Policy file errors (`src/config/policy-config.ts`, `parsePartialProjectPolicy`)

Use the existing `fail(path, message)`, which produces `` `${path}: ${message}` ``. `path` is `defaults` or `projects.<project>`.

| Key present | `fail` path | message |
| --- | --- | --- |
| `context_budget` | `${path}.context_budget` | `removed; the review budget now lives in the worker harness pack (review.maxChunkTokens)` |
| `contextBudget` | `` `${path}.contextBudget` `` | same |
| `profile` | `${path}.profile` | `removed; stack advice now lives in a worker harness pack prompt` |

`parseContextBudget` and `ESTIMATE_VALUES` are deleted.

### Operator MCP

| File | Change |
| --- | --- |
| `src/core/operator/editor.ts` | delete `HarnessKind`, `readHarness`, `writeHarness`; header: `Operator port for the policy file.` |
| `src/adapters/operator/mcp/deps.ts` | delete `HarnessKind`, `HarnessDocument`, `HarnessWrite`, `readHarness`, `writeHarness` |
| `src/adapters/operator/mcp/server.ts` | delete tools `read_harness`, `write_harness`, functions `readHarness`, `writeHarness`, `requiredProfileName`, `projectHarness`, `projectHarnessWrite`, `kindSchema`; header: `Operator MCP: review status and policy edits for an administrator.` |
| `src/adapters/operator/policy-harness.ts` | delete harness options (`rootDir`, `reviewPromptPath`, `assistantPromptPath`, `profilesDir`), `readHarness`, `writeHarness`, `#locate`, `fingerprintFor`, profile helpers, the `profileVersionTag` and `harnessFingerprint` imports; constructor requires only `policyPath`; `serializeProject` stops writing `context_budget` (02-01) and `profile` (02-03) |

### Images and files

- `deploy/Dockerfile` stage `core`: delete `COPY prompts ./prompts` and `COPY profiles ./profiles`.
- `deploy/Dockerfile.dev`: delete the same two lines (keep `COPY harness ./harness`).
- `deploy/docker-compose.dev.yml`: delete the `../prompts` and `../profiles` mounts and `MIRA_PROFILES_DIR` from the core services.
- `deploy/config.example.yml`: delete every `profile` and `context_budget` line and their comments.
- `git rm -r prompts profiles`.

## Out of scope

- Engines, params, `WORKER_ENGINE` (Phase 3). Docs other than code comments (Phase 5). Store schema: `prompt_version` columns stay; only the value changes.

## Acceptance

- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` exit 0.
- `rg -n -i "profile_guidance|profilesDir|MIRA_PROFILES_DIR|WORKER_PROMPTS_DIR|promptRevision" src deploy` → matches only the two removed-env error messages in `src/config/worker.ts` and their tests.
- `rg -n "contextBudget|context_budget|ContextBudget" src/core src/config src/contracts src/adapters/operator` → matches only the two policy errors and their tests.
- `rg -n "read_harness|write_harness|HarnessKind" src` → no match.
- `Test-Path prompts`, `Test-Path profiles` → `False` after `git rm` (an ignored local `prompts/debug.log` may keep the folder on disk; `git ls-files prompts profiles` must be empty).

## Plans

- [x] [02-01](./02-01-PLAN.md) — contract v2: drop `contextBudget` and `profile` from the snapshot, `harnessRevision`, core `contextBudget` removal
- [x] [02-02](./02-02-PLAN.md) — operator MCP without harness editing
- [x] [02-03](./02-03-PLAN.md) — core without profiles and prompts; `review.v5`; images and files
