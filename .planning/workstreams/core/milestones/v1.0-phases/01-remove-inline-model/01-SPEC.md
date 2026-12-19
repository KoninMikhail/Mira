# Phase 1 spec: remove the inline model path

**Requirements:** RM-01 · **Depends on:** core Phase 0 ("Decision: go" in `00-01-SUMMARY.md`) · **Changes live behavior:** no for users (production already runs every project with `MIRA_EXECUTION=worker`); yes for operators (env and `/admin/secrets`, see Behavior)

## Goal

`core` cannot call a model. The review pipeline is prepare → dispatch; the note handler classifies and dispatches; results are handled by the
existing result handler. `api`, `poller`, and `orchestrator` start without `LLM_*`. There is no `inline` or `shadow` mode left.

## Decisions taken in this spec

- **OD-1 (unchanged):** core keeps computing the guidance fingerprint from `prompts/` and `profiles/` (`guidanceVersion` in `main.ts`,
  `src/config/profiles.ts` stays). The worker keeps echoing `promptRevision`; `worker.prompt_revision_mismatch` stays.
- **Pipeline = prepare → dispatch.** Policy, guidance fingerprint, CI presence wait, `seen` check, presence acks, and CI evidence stay exactly as
  today. Then the pipeline calls a required `dispatch: ReviewDispatch`. The engine loop, the unavailable-result build, partition, aggregate,
  normalize, publish, and `store.record` leave the pipeline (the result handler already publishes and records worker results).
- **`ReviewDispatch` replaces `ReviewExecution`.** New file `src/core/dispatch/review-dispatch.ts`; `review-execution.ts` and its test are deleted.
  Outcomes: `'dispatched' | 'duplicate' | 'stale-head' | 'not-ready' | 'bus-unavailable'`. `'bus-unavailable'` is not retried by the pipeline:
  the ledger row is already `dispatched` and the sweeper retries it (the legacy queue `nack` drops jobs, so throwing would not retry).
- **No diff refs: bounded wait instead of the inline fallback.** Phase 6 fell back to inline when GitLab had not computed diff refs yet
  (`review.dispatch_fallback`). Now `'not-ready'` re-enqueues the job through `onWaiting` (the same 30 s delayed re-enqueue the CI wait uses,
  `CI_RETRY_MS`) while the job age (`clock.now() - job.enqueuedAt`) is below `diffRefsWaitMs` (default `DIFF_REFS_WAIT_MS = 30 * 60_000`).
  30 minutes is longer than `CI_WAIT_TIMEOUT_MS` (25 min, `src/core/ci/classify.ts`), so a job that waited for CI still gets retries.
  After that the pipeline logs `warn review.dispatch.gave_up` and drops the job. The presence ack is not repeated as a new note on retry:
  the GitLab publisher reuses the ack note of the same head SHA (`lastNoteWithAck`, `src/adapters/publisher/gitlab/gitlab-publisher.ts:213-214`).
- **Assistant notes always dispatch.** `handleMrNote` keeps loading the discussion and classifying the note; a chat intent or
  `rewrite-description` command calls the now required `assistantDispatch`. The inline `runAssistant`, `applyRewrittenDescription`,
  `postReply`, and `unwrapDescription` are deleted (the result handler and the worker own them). `DESCRIPTION_UPDATED_REPLY` stays exported
  (the result handler imports it). `AssistantDispatch` returns `'dispatched' | 'skipped'`: `'skipped'` only when GitLab has no diff refs
  (log `warn assistant.dispatch_skipped`; the user gets no answer and can ask again — the same as a lost reply today).
- **Modes are gone; the variables fail loudly.** `readExecutionSettings` accepts `MIRA_EXECUTION` unset or `worker` (case-insensitive,
  `main.ts` logs `warn execution.env_deprecated`) and throws for any other value; a non-empty `MIRA_EXECUTION_PROJECTS` throws.
  Silently ignoring `MIRA_EXECUTION=inline` would let an operator believe a rollback happened. `ExecutionMode`, `executionModeFor`,
  `WorkerBridge.modeFor`, and `ExecutionSettings.mode/projects` are removed.
- **Shadow is removed everywhere:** `src/core/dispatch/shadow.ts` (+ test), the result-handler shadow branch and the `'shadow-recorded'`
  disposition, `ShadowSide`, `CommandMeta.shadow`, `CommandRecord.shadowInline/shadowWorker`, `CommandLedger.recordShadow` (port, memory,
  Postgres, contract rows 13–14). The `shadow_inline` / `shadow_worker` columns stay in `worker_command` (no migration; `SELECT *` ignores them).
  Phase 0 check D1 guarantees no open `shadow:` row is left; otherwise the sweeper would expire it as a normal review and publish an unavailable note.
- **The Phase 7 abandon code is removed** (`abandon-commands.ts` + test, `CommandLedger.abandonOpen`, contract rows 17–19, the `globalAbandon`
  contract option, Postgres unit tests 20–21, the `main.ts` wiring): it only runs in `inline` mode, which no longer exists. Rollback is the worker
  image tag (runbook §8).
- **The bridge is always open for `api` and `orchestrator`**, and both require `MIRA_STORE=postgres` (`Error('ROLE=<role> requires MIRA_STORE=postgres (worker command ledger)')`).
  The `poller` opens no bridge and keeps any store. The pipeline is built only in the `orchestrator` block.
- **The MCP tag leaves the review key.** Core no longer opens `MIRA_MCP_CONFIG`; `promptVersion` becomes plain `PROMPT_VERSION`. If a core role had
  `MIRA_MCP_CONFIG` with tools (Phase 0 F1), every open MR gets one automatic re-review after the deploy (accepted in the Phase 0 summary).
- **Engine types survive only inside `src/adapters/engine/` until Phase 2.** `ReviewEngine`, `AssistantEngine`, `AssistantRequest` move from core
  ports to a new `src/adapters/engine/legacy-ports.ts` used by the legacy adapters (`openai-chat-engine`, `deepseek-direct`, `render-prompt`),
  their tests, `src/entrypoints/typed-dev-deepseek.ts` (if core Phase 3 has not deleted it yet), and `src/entrypoints/parity/assistant-parity.test.ts`.
  Phase 2 deletes the whole `src/adapters/engine/` tree, the shim included (02-SPEC Removal list).
- **`AssistantThreadMessage` → contract `ThreadMessage`** (`src/contracts/worker`), used by `thread.ts`, `assistant-dispatch.ts`, and the shim.
- **`ToolCatalog` / `ToolDefinition` leave core ports.** Core has no model, so it has no tools. The MCP adapter (`src/adapters/tools/mcp/`) types itself
  with `WorkerToolCatalog` / `WorkerToolDefinition` from `src/worker/ports/` (allowed by INTERFACES.md §1 for "other adapters"); the shim re-exports
  them as `ToolCatalog` / `ToolDefinition` for the legacy engine.
- **Review goldens are frozen before the legacy pipeline goes.** `review-parity.test.ts` compares the worker handler with the legacy pipeline.
  Plan 01-01 adds the legacy output as literal `expected` values to each case; plan 01-02 deletes the legacy half, so the worker handler keeps a
  fixed golden test. `render-parity` and `assistant-parity` stay until Phase 2 (they use `render-prompt.ts`, which stays).
- **Config:** `MiraConfig = { gitlab }`; `src/config/llm.ts` and `llm.test.ts` are deleted (the ROADMAP said "moves to `src/config/worker.ts`":
  that file already exists since worker Phase 3 with its own `WORKER_LLM_*` variables, so nothing moves). `RotatableConfig = { gitlab }`,
  `ROTATABLE_KEYS = ['GITLAB_TOKEN']`. `PUT /admin/secrets` with `LLM_API_KEY` returns 400 `{ error: 'unknown key: LLM_API_KEY' }`.
  `.env.example` keeps the `LLM_*` lines, re-commented: the dev compose `worker` service maps them to `WORKER_LLM_*` (06-05 Task 4).
- **Metrics:** `PipelineHooks` keeps only `onReviewStart` (called when a review is `dispatched`). `onReviewDone` / `onEngineError` go;
  the metric names stay in `METRIC_NAMES` (the registry is not exported anyway; see 00-SPEC).

## Behavior

### `createReviewDispatch({ dispatcher })`

`dispatch({ job, policy, reviewKey, ci })` → `dispatcher.dispatch({ kind: 'review', commandId: reviewCommandId(reviewKey, job), projectId: job.projectId,
mrIid: job.mrIid, expectedHeadSha: job.headSha, policy, payload: { trigger: job.trigger, mode: 'standard', ...(ci ? { ci } : {}) },
meta: { reviewKey, trigger: job.trigger } })`; outcome map: `dispatched` → `'dispatched'`, `duplicate` → `'duplicate'`, `stale-head` → `'stale-head'`,
`no-diff-refs` → `'not-ready'`, `bus-unavailable` → `'bus-unavailable'`. Dispatcher errors propagate.

### Pipeline after the seen/ack steps

```
ci = await loadCiEvidence(deps, job, presence)
outcome = await deps.dispatch({ job, policy, reviewKey, ci })
not-ready: ageMs = now - Date.parse(job.enqueuedAt) (non-finite → 0)
           ageMs < (deps.diffRefsWaitMs ?? DIFF_REFS_WAIT_MS) → log info review.dispatch.waiting; deps.onWaiting?.(job)
           otherwise → log warn review.dispatch.gave_up { ...logFields, waited_ms: ageMs }
           return
bus-unavailable: log warn review.dispatch_bus_failed { ...logFields }; return   (the sweeper retries the ledger row)
otherwise: outcome === 'dispatched' → deps.hooks?.onReviewStart?.()
           ciOutcomeMayChange(presence.kind) → deps.onCiMayChange?.(job)
           log info review.dispatched { ...logFields, prompt_version, outcome }
```

### `createAssistantDispatch({ dispatcher, logger, clock })`

Same command building as Phase 6 worker mode (06-SPEC "Assistant dispatch"). Outcomes: `dispatched` / `duplicate` / `bus-unavailable` → `'dispatched'`
(bus failure logs `error assistant.dispatch_failed`); `no-diff-refs` → `'skipped'` with `warn assistant.dispatch_skipped { project_id, mr_iid, kind }`;
a thrown dispatcher error → `'dispatched'` with `error assistant.dispatch_failed` (unchanged).

### `handleMrNote`

Unchanged classification. `dispatchAssistant(note, channel, discussion, deps)` (replaces `runAssistant`): `headSha === ''` → return; otherwise inside
`try`: `thread = discussion ? threadMessages(discussion, deps.botUsername) : []`, `discussionId = note.discussionId ?? discussion?.id`,
`await deps.assistantDispatch({ note, channel, thread, discussionId, policy: deps.resolvePolicy(note.projectId) })`; `catch` → log `error assistant.failed`
`{ project_id, mr_iid, channel, error }` (never throws: `main.ts` calls `void handleMrNote(...)`).

### `readExecutionSettings(env)`

Returns `{ defaultRoute, defaultModel?, sweepMs, graceMs }` (rules for the four fields unchanged). `MIRA_EXECUTION` trimmed + lowercased:
`''` or `worker` → OK; any other value `v` → `Error('MIRA_EXECUTION=<v> is no longer supported: core always dispatches to the worker; unset MIRA_EXECUTION')`
(`<v>` is the raw trimmed value). `MIRA_EXECUTION_PROJECTS` with at least one non-empty comma item →
`Error('MIRA_EXECUTION_PROJECTS is no longer supported: every project uses the worker; unset it')`.

## Removal list

| Removed | Where | Plan |
| --- | --- | --- |
| `ReviewEngine`, `AssistantEngine`, `AssistantRequest`, `AssistantThreadMessage`, `ToolCatalog`, `ToolDefinition` | `src/core/ports/index.ts` | 01-01 (tools, thread alias), 01-03 |
| `FakeReviewEngine`, `FakeAssistantEngine` and the `FakeReviewEngine` ports test | `src/core/ports/fakes.ts`, `ports.test.ts` | 01-03 |
| `ExecutionMode`, `ShadowSide`, `CommandMeta.shadow`, `CommandRecord.shadowInline/shadowWorker`, `recordShadow`, `abandonOpen` | ports, fakes, Postgres ledger, contract | 01-02 |
| `executionModeFor`, `mode` / `projects` settings | `src/config/execution.ts` | 01-02 |
| `review-execution.ts`, `shadow.ts` (+ tests) | `src/core/dispatch/` | 01-02 |
| shadow branch, `'shadow-recorded'` | `src/core/orchestrator/handle-result.ts` | 01-02 |
| `abandon-commands.ts` (+ test) and exports | `src/core/orchestrator/` | 01-02 |
| engine loop, unavailable build, partition/aggregate/normalize calls, publish + record, `contextBuilder`, `createEngine`, `execution`, `pickUnavailableSummary`, `onReviewDone`, `onEngineError` | `src/core/orchestrator/pipeline.ts` | 01-02 |
| `runAssistant` inline body, `applyRewrittenDescription`, `postReply`, `unwrapDescription`, `NoteContextBuilder`, deps `contextBuilder`, `createEngine`, `publishReplies` | `src/core/assistant/handle-note.ts`, `index.ts` | 01-02 |
| `createChatEngine`, `makeEngine`, `ContextBuilder` wiring, `checkoutOption`, `workspaceRoot`, `openConfiguredMcp`, `reviewPromptVersion`, `tools?.close()`, abandon wiring, `bridge.modeFor` | `src/entrypoints/main.ts`, `worker-bridge.ts` | 01-02 |
| legacy half of the review golden test | `src/entrypoints/parity/review-parity.test.ts` | 01-02 |
| `readLlmSettings`, `LlmSettings`, `MiraConfig.llm` | `src/config/llm.ts` (deleted), `index.ts` | 01-03 |
| `LLM_API_KEY` rotation | `src/config/runtime-secrets.ts` (+ tests), admin-secrets tests | 01-03 |

Deleted tests and their equivalents are listed per task in the plans. Tests of removed modes (inline, shadow, abandon) have no equivalent by decision.

## Out of scope

- Deleting `src/adapters/engine/**`, `src/core/context`, `partition`, `aggregate`, `normalize`, `validateFindings`, `classifyUnavailableError`,
  `render-parity` / `assistant-parity` (Phase 2).
- The lint rule forbidding engine imports in core (Phase 2 tightens `mira/layer-boundaries`).
- Removing `MIRA_CHECKOUT*`, `WORKSPACE_ROOT` from the core services in `deploy/docker-compose.prod.yml` (core no longer reads them; Phase 4 does per-service env).
- `ROLE=worker` alias (stays deprecated until Phase 4).
- text about rotatable keys and the memory bank beyond one false line (Phase 4, RM-05).
- Metric export.

## Acceptance

- `rg -n "ReviewEngine|AssistantEngine|AssistantRequest|AssistantThreadMessage|ToolCatalog|createEngine|contextBuilder" src/core` → no match.
- `rg -n "MIRA_EXECUTION_PROJECTS|executionModeFor|ExecutionMode|recordShadow|shadow-recorded|abandonOpen|createChatEngine|readLlmSettings" src` → no match
  (except the `MIRA_EXECUTION_PROJECTS` rejection in `src/config/execution.ts` and its test).
- `rg -n "adapters/engine" src/core src/entrypoints/main.ts` → no match.
- Unit: `api`, `poller`, `orchestrator` config loads with only `GITLAB_BASE_URL` + `GITLAB_TOKEN` (`loadConfig` test).
- Dev stack (01-03 human check): `api`, `poller`, `orchestrator` start with `LLM_*` removed from their environment; review, describe, and reply
  run end to end in dry-run (`MIRA_PUBLISHER=log`) through the worker.
- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` exit 0.

## Plans

- [x] [01-01](./01-01-PLAN.md) — preparation without behavior change: freeze review goldens, legacy engine shim, MCP tool types, `ThreadMessage`
- [x] [01-02](./01-02-PLAN.md) — always dispatch: settings and bridge, review path, assistant path, shadow and abandon removal
- [x] [01-03](./01-03-PLAN.md) — engine ports and fakes, `LLM_*` config and secret rotation, env docs, dev-stack check
