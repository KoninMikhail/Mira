# Phase 2 spec: remove execution logic from core

**Requirements:** RM-02 · **Depends on:** core Phase 1 (inline model path gone), worker Phases 2, 3, 4 (the owners exist) · **Changes live behavior:** no — this is dead-code removal after the worker cutover

## Goal

Every execution concern (checkout, partition, aggregate, normalize, findings
validation, prompt rendering, model call, failure classification) has a single
owner in `src/worker/`. `src/core` keeps only orchestration: dispatch, result
handling, publication, idempotency, policy, routing, CI classification, chatops,
presence, operator.

## Decisions taken in this spec

- **OD-1 (unchanged):** `src/config/profiles.ts` stays in core; core keeps computing the guidance fingerprint from `prompts/` and `profiles/`.
  Removing `profiles.ts` and prompt rendering from core is **out of scope** for this phase and for the whole core workstream.
- **`src/core/findings/order.ts` STAYS in core.** The roadmap lists it for removal, but `orderFindings` is imported by two publishers that stay
  in core (`src/adapters/publisher/gitlab/gitlab-publisher.ts`, `src/adapters/publisher/log/log-publisher.ts`). Deleting it would break the build.
  Only `src/core/findings/validateFindings.ts` is removed. See "Deviations" below and the final report. The worker keeps its own copy of the
  ordering logic (worker Phase 4); core keeps `order.ts` for publication.
- **`DEFAULT_MAX_FINDINGS` moves out of `normalize`.** The constant (`= 50`) currently lives in `src/core/normalize/normalize.ts`. `normalize` is deleted
  here, but the core worker bridge (`src/entrypoints/worker-bridge.ts`) and dispatch still need the cap. It is relocated to `src/core/dispatch/build-command.ts`
  and re-exported from `src/core/dispatch/index.ts` (INTERFACES.md §8.2 addition).
- **Contract domain types are imported directly from `src/contracts/worker`.** Worker Phase 1 moved `Severity`, `Verdict`, `FindingCategory`, `Confidence`,
  `Finding`, `ReviewResult`, `TriggerKind`, `ChangedFile`, `CiReviewStatus`, `CiFailure`, `CiContext` into contracts and re-exported them from
  `src/core/domain/index.ts`. This phase deletes those re-exports and rewrites every importer to import from `../contracts/worker/index.ts` directly.
  The domain-local types (`JobKey`, `ReviewJob`, and `ReviewContext`/`ReviewUnit` if still present) stay in `src/core/domain/index.ts`.
- **`classifyUnavailableError` (message-based classification) is removed; note rendering stays.** `pickUnavailableReviewSummary`,
  `unavailableReviewResult`, `isUnavailableReview`, `UnavailableKind`, and `UNAVAILABLE_REVIEW_NOTE` stay in `src/core/unavailable-review.ts`
  (the result handler and publishers use them). Only the regex `classifyUnavailableError` and its test go; the worker owns it as `classifyUnavailableMessage`
  (`src/worker/runtime/classify-failure.ts`, worker Phase 2).
- **Dead behavior is dropped, not ported.** The `.mira/context.json` writing in the context builder (`writeContext`) has no runtime owner after Phase 1;
  it is deleted with the module, not recreated in the worker.
- **Lint boundaries are tightened in this phase.** The `mira/layer-boundaries` rule (worker Phase 1) already forbids `core` → `worker*`. This phase adds, for
  the `core` layer, forbidden bare specifiers `node:child_process`, `child_process`, `openai`, `@anthropic-ai/sdk`, `@cursor/sdk`, `@opencode/sdk`, and the
  `worker-adapter` layer, so the removed concerns cannot reappear in core.

## Removal list

Deleted (with `git rm`):

- `src/core/context/` — `checkout.ts`, `context-builder.ts`, `mirror-checkout.ts`, `workspace.ts`, `index.ts`, and the co-located tests
  `context-builder.test.ts`, `mirror-checkout.test.ts`.
- `src/core/partition/` — `glob.ts`, `partition.ts`, `index.ts`, `partition.test.ts` (and `.gitkeep`).
- `src/core/aggregate/` — `aggregate.ts`, `index.ts`, `aggregate.test.ts` (and `.gitkeep`).
- `src/core/normalize/` — `normalize.ts`, `index.ts`, `normalize.test.ts`.
- `src/core/findings/validateFindings.ts` and `src/core/findings/findings.validate.test.ts`.
- `src/adapters/engine/` — `render-prompt.ts` (and its test), `http/openai-chat-engine.ts` (+ test), `http/deepseek-direct.ts` (+ test),
  and the barrel/index files in that tree.
- The migration-proof tests `src/entrypoints/parity/render-parity.test.ts` and `assistant-parity.test.ts` (plus any fixtures only they use): they import the
  `render-prompt`/engine shim that this phase deletes and have no worker equivalent by nature. **`review-parity.test.ts` stays** — Phase 1 (01-SPEC) converted
  it to a standalone worker golden with literal expected values; it no longer imports the engine.
- The Phase 1 engine shim `src/adapters/engine/legacy-ports.ts` (`ReviewEngine`/`AssistantEngine`/`AssistantRequest`), deleted with the rest of the engine tree.

Edited (symbols removed, file kept):

- `src/core/unavailable-review.ts` — remove `classifyUnavailableError` and its `UnavailableErrorKind`/related map; keep everything else.
- `src/core/findings/index.ts` — stop exporting `validateFindings`; keep the `order.ts` exports.
- `src/core/domain/index.ts` — remove the contract-type re-exports; keep `JobKey`, `ReviewJob` (and `ReviewContext`/`ReviewUnit` only if still imported).
- `src/core/dispatch/build-command.ts`, `src/core/dispatch/index.ts` — host and export `DEFAULT_MAX_FINDINGS`.
- Every file importing a removed symbol — rewrite the import (see the plans' importer tables).
- `scripts/lint/oxlint-plugin.mjs` and its test — extend the `core` forbidden set.

## Out of scope

- Removing `src/config/profiles.ts` or core prompt fingerprinting (OD-1).
- Removing `src/core/findings/order.ts` (kept for publication).
- Typed-delivery removal (Phase 3) and image/doc changes (Phase 4).
- Re-exports from `src/core/policy/types.ts` (`Strictness`, `ReviewLocale`, `ContextBudget`, `ContextBudgetEstimate`): they re-export from contracts but
  policy is a core-owned concern; leaving them is a style question, not dead code. Tracked as an open question, not changed here.

## Acceptance

- `rg -n "from '.*adapters/engine" src/core src/entrypoints` → no match; `rg -n "child_process" src/core` → no match.
- `rg -n "src/core/context|core/partition|core/aggregate|core/normalize|validateFindings|classifyUnavailableError" src test` → only `.planning/` / docs matches.
- Every deleted test maps to a worker test that asserts the same behavior (tables in 02-02); no behavior loses coverage. Any unmapped test is a STOP item.
- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` all exit 0.
- The RM-02 DoD import check passes.

## Plans

- [ ] [02-01](./02-01-PLAN.md) — domain imports to contracts, remove `adapters/engine`, remove `classifyUnavailableError`, relocate `DEFAULT_MAX_FINDINGS`, tighten lint
- [ ] [02-02](./02-02-PLAN.md) — remove `context`, `partition`, `aggregate`, `normalize`, `validateFindings`; map each deleted test to its worker owner
