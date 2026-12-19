# GSD Roadmap: Worker

**Status:** Phase 7 plan 07-02 is closed as-is on 2026-12-18. The recorded evidence is the 06-05 dev-stack review. The soak, reply, describe, and the image-tag drill were not run.

**Architecture:** [Worker layer](../../../docs/04-architecture/worker-layer.md)

**Scope:** [Requirements](./REQUIREMENTS.md) · **Baseline:** [Research](./RESEARCH.md) · **Follow-up:** removal from core — [core roadmap](../core/ROADMAP.md)

## Strategy

- **Copy, then delete.** Phases 1–5 add `src/contracts/`, `src/worker/`, and new adapters next to the legacy code and do not change live behavior. The legacy pipeline keeps running. Logic is copied into `worker` with its tests; the `core` workstream deletes the originals after cutover.
- **Additive bridge.** Phase 6 was specified behind `MIRA_EXECUTION`, including an `inline` default and shadow. As of 2026-12-18 the live contract is worker-only: unset or `worker` boots, and `inline`, `shadow`, and a project list throw. Phase 6 below keeps the original scope. Phase 7 does not run those modes.
- **Parity first.** The `openai` adapter reproduces today's HTTP engine before any other SDK is enabled. Cursor, Anthropic, and OpenCode follow in that order, and each one passes the same contract suite.
- **TDD per plan.** Each plan follows the same order: specification, failing test, implementation, verification. Use `--ws worker`.

## Phases

- [ ] **Phase 1: Contracts and layer boundaries**
- [ ] **Phase 2: Worker runtime and Rabbit transport**
- [ ] **Phase 3: LLM port, openai adapter, read-only workspace**
- [ ] **Phase 4: Review handler**
- [ ] **Phase 5: Describe and reply handlers**
- [ ] **Phase 6: Core bridge and shadow mode**
- [x] **Phase 7: Worker-only cutover**
- [ ] **Phase 8: Cursor SDK adapter**
- [ ] **Phase 9: Anthropic SDK adapter**
- [ ] **Phase 10: OpenCode SDK adapter**

```mermaid
flowchart LR
    P1[1 Contracts] --> P2[2 Runtime]
    P2 --> P3[3 LLM + workspace]
    P3 --> P4[4 review]
    P3 --> P5[5 describe, reply]
    P4 --> P6[6 Bridge + shadow]
    P5 --> P6
    P6 --> P7[7 Cutover]
    P3 --> P8[8 Cursor]
    P3 --> P9[9 Anthropic]
    P3 --> P10[10 OpenCode]
    P7 --> CORE[core workstream]
```

Phases 8–10 can be developed in parallel with 4–7 once the port exists. A route on a new adapter is enabled only after phase 7.
The child-process env scrub every SDK relies on ships in Phase 3 (plan 03-05 Task 3), not in an adapter phase.

## Phase Details

### Phase 1: Contracts and layer boundaries

**Spec:** [phases/01-contracts/01-SPEC.md](phases/01-contracts/01-SPEC.md) (wins over this roadmap). **Plans (2):** [01-01](phases/01-contracts/01-01-PLAN.md), [01-02](phases/01-contracts/01-02-PLAN.md).

**Goal:** core and worker share one versioned wire contract, and lint enforces the layer rules.
**Requirements:** CTR-01, CTR-02. **Depends on:** none.

Scope:

- `src/contracts/worker/`: `envelope.ts`, `context.ts`, `commands.ts`, `results.ts`, `review-output.ts`, `codec.ts` (see the draft in worker-layer.md §5).
- Move `ReviewResult`, `Finding`, `Verdict`, `Severity`, `FindingCategory`, `Confidence`, `ChangedFile`, `CiContext`, `TriggerKind` into contracts. `core/domain/index.ts` re-exports them, so no core import changes.
- Codec errors take the taxonomy from `src/core/routing/envelope.ts` decode (`malformed`, `unversioned`, `unsupported-version`) plus `unknown-kind` and `too-large`.
- Lint: `no-restricted-imports` overrides per directory in `.oxlintrc.json` (contracts → nothing; core ↛ worker; worker ↛ core, adapters). If oxlint overrides cannot express it, add a rule to `scripts/lint/oxlint-plugin.mjs`.
- Reference doc `docs/03-reference/worker-contract.md` (fields, limits, versioning rule).

**Exit:** round-trip and rejection tests for every kind pass; a deliberate bad import fails `npm run lint`; `typecheck`, `lint`, `test` green.

### Phase 2: Worker runtime and Rabbit transport

**Spec:** [phases/02-runtime/02-SPEC.md](phases/02-runtime/02-SPEC.md) (wins over this roadmap). **Plans (3):** [02-01](phases/02-runtime/02-01-PLAN.md), [02-02](phases/02-runtime/02-02-PLAN.md), [02-03](phases/02-runtime/02-03-PLAN.md).

**Goal:** a worker process that consumes commands, executes a handler by kind under a deadline, and publishes exactly one result per delivery.
**Requirements:** RUN-01, RUN-02, RUN-03. **Depends on:** 1.

Scope:

- `src/worker/ports/transport.ts` (`CommandSource`, `ResultSink`, `Clock`, `Logger`), `runtime/worker-loop.ts`, `execute.ts`, `registry.ts`, `classify-failure.ts`.
- Failure classification ported from `src/core/unavailable-review.ts` (auth, model, network, output) into `classify-failure.ts`; the copy in core stays until the core workstream.
- `src/adapters/queue/rabbit/worker-topology.ts` (exchanges, route queue with DLX, result exchange/queue), `worker-command-consumer.ts`, `worker-result-publisher.ts`. The confirm helper is taken from `typed-confirm-publish.ts` (`mandatory`, drain, `waitForConfirms`, `unroutable`).
- `src/config/worker.ts` and `src/entrypoints/worker/main.ts` with an echo handler for smoke.
- In-memory transport fake for tests.

**Exit:**

- tests cover deadline expiry before start and during run, unknown kind, crash before ack (redelivery), unroutable result publish (no ack), and SIGTERM drain;
- the worker boots in compose with only `RABBIT_URL` and `WORKER_ROUTE`;
- the integration test against real RabbitMQ runs in the dev compose stack.

### Phase 3: LLM port, openai adapter, read-only workspace

**Spec:** [phases/03-llm-workspace/03-SPEC.md](phases/03-llm-workspace/03-SPEC.md) (wins over this roadmap). **Plans (5):** [03-01](phases/03-llm-workspace/03-01-PLAN.md), [03-02](phases/03-llm-workspace/03-02-PLAN.md), [03-03](phases/03-llm-workspace/03-03-PLAN.md), [03-04](phases/03-llm-workspace/03-04-PLAN.md), [03-05](phases/03-llm-workspace/03-05-PLAN.md).

**Goal:** handlers can call a model through `LlmRunner` and read a checkout through `RepoWorkspace`, at parity with today's engine.
**Requirements:** LLM-01, LLM-05, WS-01. **Depends on:** 2.

Scope:

- `src/worker/ports/llm.ts`, `workspace.ts`, `tools.ts`, `prompts.ts`.
- `src/adapters/llm/openai/` on the `openai` SDK: `maxRetries: 0`, `apiKey: async () => key`, `signal` and `timeout` taken from the deadline, `response_format` json_object/json_schema with the 400 fallback, the tool loop over `ToolCatalog`, `usage` → `TokenUsage` and the `tokens_used_total` metric. Ported from `src/adapters/engine/http/openai-chat-engine.ts`.
- Provider profile `deepseek` in the same adapter, ported from `src/adapters/engine/http/deepseek-direct.ts`: thinking, `reasoning_effort`, `max_tokens`, model allowlist, `finish_reason: length` as a permanent failure.
- `src/adapters/llm/contract/`: the shared suite with a fake OpenAI-compatible server and sanitized fixtures.
- `src/adapters/workspace/git/` ported from `src/core/context/{checkout,mirror-checkout,workspace}.ts`. The checkout is pinned to `diffRefs` instead of branch names, the credential goes through `GIT_ASKPASS` or `http.extraHeader` from a file (never in the URL), git children get an allowlisted env, and `gcWorkspaces` runs at startup.
- Rules tail (`AGENTS.md`, `.cursor/rules`, 48 KiB, `.env` skipped) as `RepoWorkspace.readRules()`.
- Key source: env or a `*_FILE` path re-read per call (no `/admin/secrets` in the worker).

**Exit:**

- the contract suite is green for `openai`;
- the checkout tests cover the SHA pin, a missing SHA (`stale-input`), no token in argv or URL, and cleanup after a throw;
- one credentialed dry-run against the current `LLM_BASE_URL` is a human checkpoint and does not run in CI.

### Phase 4: Review handler

**Spec:** [phases/04-review-handler/04-SPEC.md](phases/04-review-handler/04-SPEC.md) (wins over this roadmap). **Plans (3):** [04-01](phases/04-review-handler/04-01-PLAN.md), [04-02](phases/04-review-handler/04-02-PLAN.md), [04-03](phases/04-review-handler/04-03-PLAN.md).

**Goal:** `review` commands produce the same result as the legacy pipeline.
**Requirements:** REV-01. **Depends on:** 3.

Scope (copies; originals stay in core):

| From | To |
| --- | --- |
| `src/core/partition/*` (+ `glob.ts`) | `src/worker/handlers/review/partition.ts` |
| `src/core/aggregate/aggregate.ts` | `src/worker/handlers/review/aggregate.ts` |
| `src/core/normalize/normalize.ts` | `src/worker/handlers/review/normalize.ts` |
| `src/core/findings/{validateFindings,order}.ts` | `src/worker/handlers/review/validate-findings.ts` |
| `src/adapters/engine/render-prompt.ts` | `src/worker/shared/render-template.ts` + `handlers/review/prompt.ts` |
| `OpenAiChatEngine` review composition and JSON retry (2 attempts) | `handlers/review/handle-review.ts` |
| `src/config/profiles.ts` guidance body and fingerprint | `src/adapters/prompts/fs/` behind `PromptCatalog` |

- An empty reviewable file set gives `ok` without a model call, as today.
- Partial unit failures become degradations. If every unit fails, the result is a `failed` command result. `core` renders the unavailable note, and the worker no longer builds that text.
- The ignore list is not applied in the worker (it needs the DB). `core` applies it at publication, as the publisher already does.

**Exit:** golden tests on recorded fixtures give the same `ReviewResult` from the legacy pipeline (fake engine) and the worker handler (fake `LlmRunner`); `promptRevision` matches the legacy guidance fingerprint.

### Phase 5: Describe and reply handlers

**Spec:** [phases/05-assistant-handlers/05-SPEC.md](phases/05-assistant-handlers/05-SPEC.md) (wins over this roadmap). **Plans (2):** [05-01](phases/05-assistant-handlers/05-01-PLAN.md), [05-02](phases/05-assistant-handlers/05-02-PLAN.md).

**Goal:** the two assistant kinds run in the worker.
**Requirements:** DSC-01, RPL-01. **Depends on:** 3.

Scope:

- `handlers/describe/` and `handlers/reply/` with prompts from `prompts/assistant.v1.md`. Branch by kind first; split the prompt into two files if it gets simpler.
- Ported from `src/core/assistant/handle-note.ts`: fence strip, empty-output handling. The thread-to-prompt formatting comes from `src/core/assistant/thread.ts`, while `core` keeps building `ThreadMessage[]` from GitLab discussions.
- `reply` gets optional CI evidence (today the assistant has none). This is a deliberate improvement and must be noted in the spec.

**Exit:** fixture tests for both kinds with a fake `LlmRunner`; the output contract does not change the posted text compared with today.

### Phase 6: Core bridge and shadow mode

**Spec:** [phases/06-core-bridge/06-SPEC.md](phases/06-core-bridge/06-SPEC.md) (wins over this roadmap). **Plans (5):** [06-01](phases/06-core-bridge/06-01-PLAN.md), [06-02](phases/06-core-bridge/06-02-PLAN.md), [06-03](phases/06-core-bridge/06-03-PLAN.md), [06-04](phases/06-core-bridge/06-04-PLAN.md), [06-05](phases/06-core-bridge/06-05-PLAN.md).

**Goal:** `core` can send all three kinds to the worker and process results, switched by config.
**Requirements:** BRG-01, BRG-02, BRG-03, OPS-01. **Depends on:** 4, 5.

Scope (core changes, all behind `MIRA_EXECUTION`, default `inline`):

- `src/core/dispatch/`: build commands. Inputs:
  - MR snapshot from `VcsReader`;
  - `diffRefs` (promote `GitLabReader.getDiffRefs` to the port);
  - CI evidence from `loadCiFailures`;
  - the thread (move `getDiscussion` from `VcsWriter` to a reader port);
  - the policy snapshot;
  - route and model from `src/core/routing/resolve.ts` and `src/config/route-catalog.ts`, with a default route when no catalog is configured.
- `worker_command` table in `src/adapters/store/postgres/` (command id, kind, target, attempt, status, deadline, due time, result). A sweeper handles expired and due retries (OD-2).
- Result handling in `src/core/orchestrator/`: dedupe by `commandId`, check the current head, then branch per kind:
  - `review`: `Publisher.publish` + `StateStore.record`;
  - `describe`: `updateMrDescription` + the confirmation note;
  - `reply`: `addDiscussionNote` or `createNote`;
  - `failed`: a bounded retry, or the unavailable note.

  Retry budget from the typed-delivery `decide` rules: 3 attempts, backoff 15 s then 60 s.

- Notes: in `worker` mode `api` dispatches `describe` / `reply` commands directly from `handleMrNote` (no model call). The intake queue keeps the bare `ReviewJob`; no intake union (06-SPEC decision).
- `ROLE=orchestrator` for the legacy pipeline role; `ROLE=worker` is accepted with a deprecation warning.
- `shadow` mode: run inline as today, also dispatch, and compare the worker result (verdict, finding count, fingerprint overlap) in structured logs and the ledger, with no publication. Metrics are out of scope: the registry is in-memory only and nothing exports it.
- A failed command publish (`bus-unavailable`) leaves the ledger row `dispatched`; the sweeper expires and retries it. The legacy queue `nack` drops jobs, so the pipeline does not throw.
- Deploy: `worker` service and image target in `deploy/docker-compose.dev.yml`, `deploy/Dockerfile*`; `.env.example` and `docs/03-reference/environment.md` sections for the worker.

**Exit:**

- in the dev stack in dry-run, all three kinds complete through the worker;
- tests cover a duplicate result, a stale head, a lost result (expiry), and a transient retry;
- the worker container runs without `DATABASE_URL` or a GitLab write token;
- shadow comparison is visible in logs and in `worker_command` (`shadow_inline`, `shadow_worker`).

### Phase 7: Worker-only cutover

**Spec:** [phases/07-cutover/07-SPEC.md](phases/07-cutover/07-SPEC.md) (wins over this roadmap). **Plans (2):** [07-01](phases/07-cutover/07-01-PLAN.md), [07-02](phases/07-cutover/07-02-PLAN.md).

**Goal:** Every enabled project runs `review`, `describe`, and `reply` through the worker with publication. Inline and shadow are retired (2026-12-18). Plan 07-02 is a worker-only soak plus the image-tag drill.
**Requirements:** CUT-01. **Depends on:** 6.

Scope: Plan 07-01 (done) recorded `abandonOpen` for an inline start. Plan 07-02 must not execute that path, because inline cannot boot. There is no project allowlist and no shadow parity gate. Soak gates S0–S4 stay. S5 is redeploying the previous worker image tag (`docs/05-operations/worker-cutover.md` section 8); unacked commands redeliver. `MIRA_EXECUTION` is unset or `worker`. A non-empty `MIRA_EXECUTION_PROJECTS` throws.

**Exit:** Closed as-is on 2026-12-18. Evidence is the 06-05 dev-stack review. S0–S5 were not run. Core phase 0 records the same waiver.

### Phase 8: Cursor SDK adapter

**Spec:** [phases/08-cursor-adapter/08-SPEC.md](phases/08-cursor-adapter/08-SPEC.md) (wins over this roadmap). **Plans (3):** [08-01](phases/08-cursor-adapter/08-01-PLAN.md), [08-02](phases/08-cursor-adapter/08-02-PLAN.md), [08-03](phases/08-cursor-adapter/08-03-PLAN.md).

**Goal:** a route can run on `@cursor/sdk`.
**Requirements:** LLM-02. **Depends on:** 3 (enable on a route after 7).

Scope:

- `src/adapters/llm/cursor/`: `Agent.create` with an explicit `apiKey`, `local.fs` = read-only checkout tree (`local.cwd` is a per-run state dir), tool allowlist of read tools only (no `shell`, `mcp`, `task`, web), `enableAgentRetries: false`, `run.cancel()` on deadline, `outputSchema` for review JSON, `usage` mapping, `Agent.disposeLocalStores()` on shutdown.
- Verify on the deployment target: Linux binaries, egress to Cursor's API, the actual model id.

**Exit:** contract suite green; a credentialed dry-run on one route (human checkpoint); no worker env var visible to any child process.

### Phase 9: Anthropic SDK adapter

**Spec:** [phases/09-anthropic-adapter/09-SPEC.md](phases/09-anthropic-adapter/09-SPEC.md) (wins over this roadmap). **Plans (2):** [09-01](phases/09-anthropic-adapter/09-01-PLAN.md), [09-02](phases/09-anthropic-adapter/09-02-PLAN.md).

**Goal:** a route can run on `@anthropic-ai/sdk`.
**Requirements:** LLM-03. **Depends on:** 3.

Scope: messages API, `output_config.format` json_schema, a tool loop over `ToolCatalog` with `tool_use` blocks, `maxRetries: 0`, `apiKey` function, `signal`, usage mapping, typed error mapping to failure classes.

**Exit:** contract suite green; credentialed dry-run (human checkpoint).

### Phase 10: OpenCode SDK adapter

**Spec:** [phases/10-opencode-adapter/10-SPEC.md](phases/10-opencode-adapter/10-SPEC.md) (wins over this roadmap). **Plans (2):** [10-01](phases/10-opencode-adapter/10-01-PLAN.md), [10-02](phases/10-opencode-adapter/10-02-PLAN.md).

**Goal:** a route can run on `@opencode/sdk`.
**Requirements:** LLM-04. **Depends on:** 3.

Scope:

- `create()` an embedded host per worker, and one session per command with `location.directory` = checkout.
- Permissions deny `edit`, `shell`, `webfetch`, `websearch`, `external_directory`; nothing is `ask`.
- `sessions.generate` for text plus usage, `sessions.interrupt` on deadline, JSON parsed from text with the review validator.
- Credentials through `credential.create` and never in `process.env`. Pick the explicit upstream provider and model.
- `generate` runs no tools: the model sees only the prompt (the checkout is not read through tools in this phase).

**Exit:**

- contract suite green;
- a test proves the shell is denied; no secret reaches a child (env scrub from plan 03-05);
- credentialed dry-run (human checkpoint).

## Open decisions

| ID | Question | Recommendation | Decide by |
| --- | --- | --- | --- |
| OD-1 | How does `core` keep "a guidance change re-reviews the same SHA" when prompts live in the worker? | `core` keeps fingerprinting `prompts/` and `profiles/` (both images ship them); the worker echoes `promptRevision` and `core` logs a mismatch | Phase 6 spec |
| OD-2 | Delayed retry and CI deferral without in-memory timers | `due_at` in `worker_command` plus a sweeper in `orchestrator`; no RabbitMQ delay plugin | Phase 6 spec |
| OD-3 | One queue per route for all kinds, or separate queues for `reply` | One queue per route; add a `reply` route if replies wait behind long reviews | Phase 7 metrics |
| OD-4 | Repo credential for the worker | A dedicated token with `read_repository` only, mounted as a file | Phase 3, with ops |
| OD-5 | Upstream provider and model for OpenCode; Cursor model id and egress | Verify on the deployment target before the adapter plan | Phases 8 and 10 |

## Execution notes

- The working tree had unrelated uncommitted changes (lint tooling) when this roadmap was written. Each plan starts from a clean tree.
- `src/core/typed-delivery/*` is not live. Phases 1, 2, and 6 harvest the envelope codec ideas, the confirm helper, and the retry rules. The rest is deleted in the `core` workstream.
- Known legacy defects stay legacy and are not ported:
  - the poller's `handled` set is process-local, while `onCiMayChange` runs in the worker;
  - queue dedup ignores the trigger;
  - `.mira/context.json` is written and never read;
  - `reviewOn.manual` is unused;

  Phase 6 must not rely on them.
