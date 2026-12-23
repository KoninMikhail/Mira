# Architecture overview

Mira Review Bot is an autonomous AI code-review service for GitLab MRs. The
review uses the MR diff, title, description, and required CI. The code is
**TypeScript ESM**, Node ≥ 24. The shape is a
**hexagonal architecture** (core + ports + adapters) inside a **modular
monolith**: a core image (`api`, `orchestrator`) and a worker image.

> Product context — [../01-concepts/overview.md](../01-concepts/overview.md).
> Rationale for the key decisions — [adr/README.md](./adr/README.md).
> CLI worker images — [ADR 003](./adr/003-worker-api-and-cli-images.md).
> Pilot analytics observations and scoped exports — [ADR 006](./adr/006-pilot-observations.md).

## The main invariant: the hexagon

The core does not know that the VCS is GitLab or which model API is wired. It
works through **ports** (interfaces in
`src/core/ports/index.ts`); concrete systems are plugged in as **adapters** in
`src/adapters/*`. There is one **composition root** —
`src/entrypoints/main.ts` wires core roles. `src/entrypoints/worker/main.ts` wires
the model worker. Core sends the task (MR, diff refs, CI, project policy) and
reads results. The worker owns prompts and model settings through the harness
([harness.md](../03-reference/harness.md)) and picks its engine with
`WORKER_ENGINE` (`openai`, `anthropic`, `cursor`, `opencode`, `cli`).

```mermaid
flowchart TB
    subgraph EP["entrypoints"]
        MAIN[main.ts]
        API[api/]
        WMAIN[worker/main.ts]
    end

    subgraph CORE["core (dispatch, policy, publication)"]
        DOM[domain/]
        DISP[dispatch/]
        ORC[orchestrator/]
        POL[policy/]
        IDEM[idempotency/]
        FIND[findings/]
        CHAT[chatops/]
    end

    subgraph WRK["worker (execution)"]
        HAND[handlers/review/]
        RUN[runtime/]
    end

    subgraph PORTS["ports (contracts)"]
        P[core/ports]
        WP[worker/ports]
    end

    subgraph ADP["adapters"]
        GL[vcs/gitlab/]
        LLM[llm/]
        WS[workspace/git/]
        Q[queue/rabbit/]
        ST[store/]
        PUB[publisher/]
    end

    MAIN --> CORE
    WMAIN --> WRK
    CORE --> P
    WRK --> WP
    ADP --> P
    ADP --> WP
```

### Dependency rule

```mermaid
flowchart TB
    EP[entrypoints] --> CORE
    EP --> ADP[adapters]
    ADP --> PORTS[ports]
    CORE --> PORTS
    style PORTS fill:#eef
```

| Layer | May depend on | Must not depend on |
| --- | --- | --- |
| `core/*` | `core/domain`, `core/ports`, other pure `core` modules | GitLab, the model API, HTTP, SQLite directly |
| `adapters/*` | `core/ports`, `core/domain`, client SDKs/HTTP | `entrypoints`, orchestration business logic |
| `entrypoints/*` | `core`, `adapters`, `config`, `observability` | — (the only place things are wired together) |

Dependencies point **inward, toward the core**. `src/shared` sits under every
layer and holds domain-agnostic helpers; it imports nothing else from `src/`
([ADR 001](./adr/001-shared-helper-layer.md)). Swapping an adapter (for
example, CLI → SDK) does not require rewriting the pipeline.

## Component map

```mermaid
flowchart TB
    subgraph Triggers["Incoming triggers"]
        WH_T[Webhook — implemented]
        CHAT_T[ChatOps — parser exists, ingress phase 2]
    end

    subgraph Infra["MVP infrastructure"]
        Q[(RabbitQueue)]
        W[Worker loop]
        ST[(SqliteStateStore)]
    end

    subgraph Pipeline["Review pipeline (core)"]
        POL_R[resolvePolicy]
        SEEN[StateStore.seen]
        DISP[dispatch review]
        PUB_P[Publisher.publish]
        REC[StateStore.record]
    end

    subgraph WorkerExec["Worker"]
        WS[git checkout]
        HARN["harness/ (mounted)"]
        PART_P[partition]
        LLM[adapters/llm]
        AGG_A[aggregate + normalize]
    end

    subgraph External["External systems"]
        GL_E[GitLab]
        MODEL[model engine]
    end

    WH_T --> Q
    CHAT_T -.-> Q
    Q --> W
    W --> SEEN
    SEEN --> DISP
    DISP --> WS
    WS --> GL_E
    WS --> PART_P
    HARN --> PART_P
    PART_P --> LLM
    LLM --> MODEL
    LLM --> AGG_A
    AGG_A --> PUB_P
    PUB_P --> REC
    REC --> ST
    POL_R -.-> DISP
    POL_R -.-> AGG_A
```

### Components and directories

| Component | Purpose | Code (phase 0–1) | Status |
| --- | --- | --- | --- |
| Ingress: Webhook | HTTP intake of GitLab hooks | `src/entrypoints/api/webhook.ts`, `server.ts` | ✅ `ROLE=api` |
| Ingress: auto-webhook | Hook reconcile by Maintainer membership | `src/core/onboarding/`, `GitLabHookAdmin` | ✅ optional |
| Ingress: ChatOps | `@mira review`, `@mira ignore` | `src/core/chatops/parse.ts` | 🔜 parser ready, ingress — phase 2 |
| Job Queue | Buffer from trigger to worker, dedup by `JobKey` | `src/adapters/queue/rabbit/` | ✅ RabbitMQ |
| Worker loop (core) | Intake loop; dispatches and does not run the model | `src/core/orchestrator/worker.ts` | ✅ |
| Orchestrator / Pipeline | Presence, CI, review key, then dispatch | `src/core/orchestrator/pipeline.ts`, `src/core/dispatch/` | ✅ |
| Checkout | Read-only git checkout and canonical diff | `src/adapters/workspace/git/` | ✅ worker |
| Partitioner | Diff → units | `src/worker/handlers/review/partition.ts` | ✅ |
| Aggregator | Partial results → one | `src/worker/handlers/review/aggregate.ts` | ✅ |
| Normalize | Filters, thresholds, dedup, cap | `src/worker/handlers/review/normalize.ts` | ✅ |
| Model call | SDK call → `ReviewResult` | `src/adapters/llm/`, `src/worker/handlers/review/` | ✅ |
| Publisher | Publishing findings | `src/adapters/publisher/log/` | ✅ dry-run |
| GitLab Publisher | MR summary + inline | `src/adapters/publisher/gitlab/` | 🔜 phase 2 |
| State Store | Idempotency of runs and findings | `src/adapters/store/sqlite/` | ✅ SQLite |
| Policy / Config | `review_on`, strictness; chunk budget is the harness pack | `src/core/policy/`, `src/config/` | ✅ |
| Observability | JSON log, metrics, redact | `src/observability/` | ✅ |

Full port contracts — [../03-reference/ports.md](../03-reference/ports.md).

## Processes and roles (`ROLE`)

Two images from `deploy/Dockerfile`. The core image selects a role in
`src/entrypoints/main.ts`. The worker image starts `src/entrypoints/worker/main.ts`
and does not use `ROLE`.

| `ROLE` | What starts | Purpose |
| --- | --- | --- |
| `orchestrator` | Queue consumer | Presence, CI, review key, dispatch, publication |
| `api` | `/healthz` + `/admin/secrets` + webhook | HTTP ingress |

`ROLE=worker` is rejected. The model worker is the worker image.

Operator control beyond secret rotation is the operator MCP: review status and policy, on the HTTP
roles. Prompts and model settings stay in the worker harness. The review model's
tool catalog stays in the worker harness.

```mermaid
flowchart LR
    CORE[core image] --> O[ROLE=orchestrator]
    CORE --> A[ROLE=api]
    WRK[worker image] --> W[model worker]
```

`ROLE` is required on the core image. One core process runs one role.

Behavior constants in the composition root:

- `REVIEW_KEY_VERSION = 'review.v5'` — review-key version; CI may append `+ci.green` or `+ci.red`. No prompt or profile fingerprint
- `PARTITION_VERSION = 'single.v1'` — the MVP decomposition mode

Both versions are part of `ReviewKey` for idempotency (see
[review-pipeline.md](./review-pipeline.md)).

## `src/` tree (as it is)

```text
src/
  config/                 # loadConfig(), worker env, policy-config (YAML)
  contracts/worker/       # command and result wire types
  core/
    domain/               # ReviewJob, JobKey
    ports/                # port interfaces grouped by capability (vcs, publishing, state, queue,
                          #   commands, hooks, i18n, time) + fakes/
    dispatch/             # build and send review / assistant commands
    orchestrator/         # pipeline (prepare + dispatch), handle-result, runWorker
    routing/              # route catalog
    idempotency/          # review key helpers, findingFingerprint
    policy/               # resolvePolicy, defaults, merge
    ci/                   # presence/ (required CI + wait), failures/ (traces), outcome/ (review context)
    chatops/              # parseChatOps
    presence/             # pre-review ack
    operator/             # operator MCP status and edits
    findings/             # orderFindings (severity, path, line)
    assistant/            # note-hook dispatch; publication stays in core
  worker/
    handlers/review/      # checkout follow-through: partition, prompt, aggregate, normalize
    handlers/describe/
    handlers/reply/
    runtime/              # worker loop, execute, registry
    ports/                # LlmRunner, RepoWorkspace, HarnessCatalog, ToolCatalog
  adapters/
    llm/                  # openai, anthropic, cursor, opencode, cli
    workspace/git/        # read-only checkout
    harness/fs/           # filesystem reader for the worker harness
    vcs/gitlab/           # reader and writer
    queue/rabbit/         # intake queue and the worker command bus
    store/sqlite/         # SqliteStateStore
    store/postgres/       # PostgresStateStore
    publisher/log/        # LogPublisher (dry-run)
    publisher/gitlab/     # GitLabPublisher
    tools/mcp/            # MCP tool catalog for the worker
    i18n/
  entrypoints/
    main.ts               # core composition root (api | orchestrator)
    worker/               # model-worker composition root
    api/
  observability/          # logger, metrics, redact
```

## Data model (key entities)

```mermaid
classDiagram
    class ReviewJob {
      +projectId
      +mrIid
      +headSha
      +trigger
      +enqueuedAt
    }
    class Finding {
      +severity
      +category
      +filePath
      +message
      +lineStart?
    }
    class ReviewResult {
      +verdict
      +findings[]
      +summary
      +degradations?
    }
    ReviewJob --> ReviewResult : core dispatches; the worker executes
    ReviewResult --> Finding
```

Types and fields — [../03-reference/domain-types.md](../03-reference/domain-types.md).

## Trust boundaries and egress

```mermaid
flowchart LR
    subgraph Internal["Internal network"]
        GL[GitLab self-hosted]
        SRV[Mira]
    end
    subgraph External["External services"]
        CUR[Cursor API / model]
    end
    GL <--> SRV
    SRV -- MR code + prompt --> CUR
    CUR -- JSON findings --> SRV
```

The worker image sends MR code to the engine selected by `WORKER_ENGINE`.
This matches the egress policy, see
[../05-operations/security.md](../05-operations/security.md).

Mira does not call a task tracker.

## Scaling and resilience

- **Worker stateless:** state lives in `StateStore` (SQLite); workspaces are ephemeral.
- **Horizontally:** several worker-image replicas share the command queue
  (`MIRA_QUEUE=rabbit`, `RABBIT_URL`). Core `ROLE=orchestrator` dispatches; it does not check out or call the model.
- **Concurrency:** `MAX_CONCURRENCY` (default 1); units of one MR in the MVP
  are processed **sequentially** in the pipeline loop.
- **Degradation instead of failure:** one unit's error → a degradation note, the
  other units continue; see [review-pipeline.md](./review-pipeline.md).
- **Isolation:** each MR is its own checkout under `WORKSPACE_ROOT` / tmp.

## Implementation principles

| Principle | How it is kept |
| --- | --- |
| Core has no network in tests | Fake ports in `src/core/ports/fakes/`, co-located unit tests `src/**/*.test.ts` |
| Thin adapters | Decisions stay in `core`; model execution stays in `src/worker/`; an adapter translates an external API |
| Composition roots | Core wiring in `entrypoints/main.ts`; worker wiring in `entrypoints/worker/main.ts` |
| Typed config | Fail early at startup (`loadConfig`, `PolicyConfigError`) |
| Behavior versioning | `prompt_version`, `partition_version` in `ReviewKey` |

## Where next

- The end-to-end flow of one review — [review-pipeline.md](./review-pipeline.md)
- Triggers and the `review_on` policy — [triggers.md](./triggers.md)
- MR decomposition — [decomposition-context-budget.md](./decomposition-context-budget.md)
