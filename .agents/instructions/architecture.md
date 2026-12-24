# Architecture

Full version: [`docs/04-architecture/overview.md`](../../docs/04-architecture/overview.md).
Decisions: [`adr/`](../../docs/04-architecture/adr/README.md).

## Hexagon (invariant)

`entrypoints` → `adapters` → `core` ← `contracts`. Dependencies point inward. `shared` sits
under all of them.

- `core`: domain, policy, orchestration, ports. No I/O, no checkout, no model calls.
- `adapters`: thin port implementations for GitLab, RabbitMQ, Postgres/SQLite, LLM SDKs, git, MCP, i18n.
- `worker`: a stateless executor with its own ports.
- `shared`: pure, domain-agnostic helpers (`src/shared/lib`). Every layer may import it; it imports
  nothing else from `src/`. Rules: [`conventions.md`](conventions.md).
- `config`: the only place that reads `process.env`. Only the composition roots import it.
- Composition roots: only `src/entrypoints/main.ts` (core) and `src/entrypoints/worker/main.ts` (worker).
  They read `<area>Config` and pass values into adapters and core.

`npm run lint` enforces these boundaries (`scripts/lint/oxlint-plugin.mjs`, rule `mira(layer-boundaries)`).
`src/shared` is the `shared` layer ([ADR 001](../../docs/04-architecture/adr/001-shared-helper-layer.md)):
every layer may import it, and it may import only itself, `node:*`, and `es-toolkit`. Current rules:
- `contracts/` imports only itself, `shared/`, and `node:*`.
- `core/` never imports `worker/`. In practice it imports nothing outside itself except `contracts/`.
- `worker/` never imports `core/`, `adapters/`, `config/`, or `observability/`.
- Worker-side code (`adapters/llm`, `entrypoints/worker`, `config/worker.ts`) never imports `core/`.
- Adapters never import `worker/runtime`.

**Core ports** (`src/core/ports/index.ts`): `VcsReader`, `VcsCiReader`, `VcsWriter`, `Publisher`, `Queue`,
`StateStore`, `IgnoreStore`, `CommandBus`, `CommandLedger`, `Clock`, `Translator`, `ProjectHookAdmin`.
**Worker ports** (`src/worker/ports/`): `LlmRunner`, `RepoWorkspace` / `WorkspaceProvider`,
`HarnessCatalog`, `WorkerToolCatalog`, `CommandSource` / `ResultSink`, plus logger, clock, and metrics.

## Processes

| Process | Does |
| --- | --- |
| core `ROLE=api` | GitLab webhook, `/healthz`, `/admin/secrets`, note → ChatOps dispatch, auto-webhook reconcile (`core/onboarding`), operator MCP |
| core `ROLE=orchestrator` | Consumes `ReviewJob`s, runs the pipeline, dispatches commands, handles results, publishes |
| worker image | Consumes `review` / `describe` / `reply` commands; checkout, prompt, model call, returns a result |

Wire contract: `src/contracts/worker/` (schema v2,
[`worker-contract.md`](../../docs/03-reference/worker-contract.md)). Every command carries full context:
`route`, `model`, `repo`, `mr`, `policy`, `payload`. The result carries `outcome`
(`succeeded` | `failed`), `harnessRevision` (`<pack>@<sha8>`), and `usage`. `CommandLedger` (Postgres) plus a
sweeper handle retries and deadlines.

## Review flow

1. `createReviewPipeline` (`core/orchestrator/pipeline.ts`):
   1. `resolvePolicy`.
   2. `classifyPresence`: defer automatic review on confirmed conflicts, then wait for required CI on the latest head.
      Resolution removes only temporary bot notes without replies. `@mira review` and manual runs skip both waits but read CI, including on a closed or merged MR.
      Postgres `mr_ci_watch` persists waits. Pipeline/MR hooks wake them; the orchestrator also polls.
   3. Build `ReviewKey`: head SHA + `promptVersion` `review.v5`. The CI outcome is folded in as
      `+ci.green|red|none|timeout`.
   4. `StateStore.seen`: auto triggers skip a key that was already reviewed. ChatOps and manual runs re-review
      and post a `rereview` ack.
   5. Dispatch a `review` command (`core/dispatch`, route via `core/routing`).
2. The worker (`worker/handlers/review/`) checks out the MR, partitions the diff, renders the harness pack,
   calls `LlmRunner`, then aggregates and normalizes findings into a `ReviewResult`. It reports
   `degradations[]` instead of failing.
3. `core/orchestrator/handle-result.ts` logs `review.harness`, calls `Publisher.publish`, then `StateStore.record`.
   `LogPublisher` is dry-run. `GitLabPublisher` posts notes and discussions; approval requires `ok` and
   compatible CI and merge status. A published-head watch updates readiness without model calls and
   reminds users about manual review after a push when automatic push review is off.

Details: [`review-pipeline.md`](../../docs/04-architecture/review-pipeline.md),
[`presence-and-ci-wait.md`](../../docs/04-architecture/presence-and-ci-wait.md),
[`worker-layer.md`](../../docs/04-architecture/worker-layer.md).

## Assistant (ChatOps)

A note hook goes to `classifyNote` (`core/chatops`):
- `@mira review` (and Russian aliases) queues a review;
- `@mira ignore` / `unignore` mute or unmute a finding; `help`, `status`, and a bare `@mira` answer from
  a deterministic reply with no model call;
- rewrite-description becomes a `describe` command;
- malformed mute controls and unsupported slash commands get a local joke and help hint;
- natural requests check `IntentMemory` (Postgres turn cursors and per-project examples), then
  a built-in RU/EN phrase index with bounded typo correction. Disputed keys bypass both.
  Only misses use optional v2 `reply` routing. Core chooses targets and enforces confirmation
  even on local matches. See [natural requests](../../docs/04-architecture/triggers.md#natural-requests);
- a conversational `@mira` question becomes a `reply` command (`root` or `thread`), not a `ReviewJob`.
  Thread context includes earlier turns and the original diff anchor when available.
  Every turn requires a new mention; quoted examples, code and untagged replies do not trigger Mira.

On a live publish, core first posts a status note in the same thread
(`<!-- mira:status -->`) and later edits that note into the answer
(`<!-- mira:reply -->`) or an error. Dry-run logs and does not post.
Before `updateMrDescription`, core checks the draft for lost links and checklist items
and rereads the description to avoid overwriting author edits. See
[description rewrites](../../docs/04-architecture/triggers.md#description-rewrites).

## Worker harness

The worker loads one directory: `MIRA_HARNESS_DIR`, or the built-in `harness/` when unset.
`harness.yml` maps model ids to packs; a pack may `extends` another. Resolution is pure
(`src/worker/harness/`); the filesystem reader is `src/adapters/harness/fs/`.
`ENGINE_FACTORIES` in `src/entrypoints/worker/providers.ts` maps `WORKER_ENGINE` to a runner,
including the generic `cli` engine. Published CLI images, one per agent CLI, are in `deploy/cli-workers/` ([ADR 003](../../docs/04-architecture/adr/003-worker-api-and-cli-images.md)). Core is harness-agnostic: the review key is `review.v5`
(plus a CI suffix) and core logs `review.harness`. Project policy still holds triggers,
strictness, globs, and the model id. Chunk budget and attempts are pack keys.
`review.mode: agent` makes one call per MR on engines with workspace access; packs are
checked against engine capabilities at startup. MCP servers come from the harness
pack (`mcp:`), opened per routed pack at worker start (`src/entrypoints/worker/pack-tools.ts`).
Reference: [`harness.md`](../../docs/03-reference/harness.md).

## Principles

Opt-in pilot analytics records scoped webhook facts and live findings in Postgres, not the
worker contract or process counters. The API serves `/analytics` and a read-key file export.
See [pilot analytics](../../docs/03-reference/pilot-analytics.md).

- Test core without the network: fakes in `src/core/ports/fakes/index.ts` and `src/worker/testing/fakes.ts`.
- Idempotency: `prompt_version` + `partition_version` are part of the store key. Bump them to force a re-review.
- The worker holds no state and no core secrets. All state lives in Postgres.
- Typed config with an early fail: `process.env` is read only in `src/config`, at import, into a frozen
  `<area>Config` ([`conventions.md`](conventions.md)). Logs redact secrets and diffs (`src/observability`).
- General helpers come from `src/shared`, or from `es-toolkit` when it already has the function
  ([`conventions.md`](conventions.md) §4). No private copies of `isPresent` and the like.
- Utility types come from `type-fest` when TypeScript has no built-in for them
  ([`conventions.md`](conventions.md) §5). `import type` only.
