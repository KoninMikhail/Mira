# Phase 4 spec: review handler

**Requirements:** REV-01 · **Depends on:** Phase 3 · **Changes live behavior:** no

## Goal

A `review` command executed by the worker yields the same `ReviewResult` the
legacy pipeline publishes for the same MR, diff, policy, and model output.

## Deliverables

1. `src/worker/handlers/review/` — copies of the pure review modules
   (partition + glob, aggregate, normalize + fingerprint, order, validate-findings, parse) with their tests.
2. `src/worker/shared/` — `render-template.ts`, `system-prompts.ts` (INTERFACES.md §5).
3. `src/adapters/prompts/fs/` — `loadFsPromptCatalog` (INTERFACES.md §6.4).
4. `src/worker/handlers/review/handle-review.ts` — `createReviewHandler()`.
5. Worker entrypoint registers the review handler and loads the prompt catalog.
6. Parity test `src/entrypoints/parity/review-parity.test.ts` comparing the legacy pipeline and the worker handler.

## Copy table (originals stay in core until the core workstream)

| From | To | Allowed changes |
| --- | --- | --- |
| `src/core/partition/glob.ts` | `src/worker/handlers/review/glob.ts` | none |
| `src/core/partition/partition.ts` | `src/worker/handlers/review/partition.ts` | `ReviewContext` → `ReviewUnitContext`; `buildUnitContext` copies `mrIid`, `headSha`, `title`, `description`, `sourceBranch`, `targetBranch`, `ci` instead of `job` |
| `src/core/partition/partition.test.ts` | `src/worker/handlers/review/partition.test.ts` | context fixtures adapted to `ReviewUnitContext` |
| `src/core/aggregate/aggregate.ts` (+ test) | `src/worker/handlers/review/aggregate.ts` | imports only |
| `src/core/normalize/normalize.ts` (+ test) | `src/worker/handlers/review/normalize.ts` | imports only (`findingFingerprint` from `./fingerprint.ts`) |
| `src/core/idempotency/fingerprint.ts` (+ test) | `src/worker/handlers/review/fingerprint.ts` | imports only |
| `src/core/findings/order.ts` | `src/worker/handlers/review/order.ts` | imports only |
| `src/core/findings/validateFindings.ts` (+ `findings.validate.test.ts`) | `src/worker/handlers/review/validate-findings.ts` | imports only; schema still read from `process.cwd()/schema/findings.schema.json` |
| `parseReviewText`, `stripWrappingFence` in `openai-chat-engine.ts` | `validate-findings.ts` (`parseReviewText`), `src/worker/shared/render-template.ts` (`stripWrappingFence`) | none |
| `src/adapters/engine/render-prompt.ts` | `src/worker/shared/render-template.ts` + `src/worker/handlers/review/prompt.ts` | split into `renderTemplate`, `mrValues`, `formatThread`; review-specific `ci.*` values in `prompt.ts` |
| system strings in `openai-chat-engine.ts` | `src/worker/shared/system-prompts.ts` | none |
| `harnessFingerprint` (`src/core/operator/fingerprint.ts`) | `src/adapters/prompts/fs/fingerprint.ts` | none |

## Behavior: createReviewHandler

`kind: 'review'`, `needsWorkspace: true`. `handle(ctx)`:

1. `diff = await workspace.diff()`; `rules = await workspace.readRules()`.
2. `context: ReviewUnitContext = { ...promptMrView(command, payload.ci), diff }`.
3. `units = partitionReview(context, { ignoredGlobs: policy.ignoredGlobs, contextBudget: policy.contextBudget })`.
4. `template = prompts.template('review')`; `guidance = prompts.profileGuidance(policy.profile)`;
   `promptRevision = guidanceRevision(guidance, template)`.
5. No units → return `{ output: { verdict: 'ok', summary: EMPTY_REVIEW_SUMMARY, findings: [] }, degradations: [], promptRevision }` without an LLM call.
6. `tools` usable = `ctx.tools` defined **and** `llm.capabilities.tools` **and** `ctx.tools.list().length > 0`.
   `system = tools usable ? REVIEW_SYSTEM_TOOLS : REVIEW_SYSTEM`.
7. For each unit, in order:
   - `user = renderReviewPrompt(template.body, unit.context, policy.ignoredGlobs, guidance?.body ?? '') + '\n\n# Unified diff\n' + unit.context.diff + rules`.
   - Up to `REVIEW_ATTEMPTS` (2) attempts:
     `outcome = await llm.run({ model: command.model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], output: { type: 'json', schemaName: 'review' }, signal, deadlineAt, ...(llm.capabilities.workspace ? { workspaceDir: workspace.dir } : {}), ...(tools usable ? { tools } : {}) })`;
     accumulate `usage`; `parseReviewText(outcome.text)`; success → keep the result, stop attempts.
     `LlmError` → no further attempt for this unit (same as legacy `ImmediateEngineError`).
     Parse/validation error → next attempt; after the last attempt the unit fails with
     `Error('Review degraded after retry: model output could not be validated.\n<last message>')`.
   - `signal.aborted` → rethrow immediately (the whole command hits the deadline).
   - Unit failure → `failedUnitIds.push(unit.id)`, `lastError = error`, log `review.unit.error`.
8. All units failed → throw `lastError` (execute classifies it; `core` renders the unavailable note from the failure code).
9. Otherwise `merged = aggregateResults({ results, skippedUnitIds: failedUnitIds })`;
   `normalized = normalizeFindings(merged.findings, { strictness: policy.strictness, ignoredGlobs: policy.ignoredGlobs, maxFindings: policy.maxFindings })`;
   `output = { ...merged, findings: normalized.findings.map((n) => n.finding) }`;
   return `{ output, degradations: output.degradations ?? [], usage, promptRevision }`.

`payload.mode` (`standard` | `full`) is accepted and ignored, as legacy ignores `--full`.

## Parity exceptions (documented, intended)

- The `{{ignored_globs}}` placeholder shows `policy.ignoredGlobs`; legacy showed the engine defaults. The prompt text differs; the result logic does not.
- The diff is `baseSha..headSha` from the worker checkout instead of `origin/target...origin/source`; identical when `baseSha` is the merge base.
- The unavailable note is built by `core` from `failure.code`, not by the worker.

## Out of scope

- Ignore list (`IgnoreStore`) — `core` applies it at publication.
- Describe/reply (Phase 5). Core bridge (Phase 6).

## Acceptance

- Copied tests pass in their new location; originals untouched (`git diff --stat src/core src/adapters/engine` empty).
- Handler unit tests (plan 04-03) pass.
- Parity test: four golden cases produce `deepEqual` results from the legacy pipeline (real `OpenAiChatEngine` with a fake fetch) and the worker handler (real openai runner with `OpenAiFake`).
- `promptRevision` equals the legacy guidance fingerprint parts (`<profile>@<sha8>+review.v4@<sha8>`, or `review.v4@<sha8>` without a profile).

## Plans

- [x] [04-01](./04-01-PLAN.md) — copy pure review modules with tests
- [x] [04-02](./04-02-PLAN.md) — shared templates, system prompts, fs prompt catalog
- [x] [04-03](./04-03-PLAN.md) — review handler, worker wiring, parity test
