# Worker layer

Target design for model execution in Mira: a stateless worker, a command bus, and LLM calls through SDK adapters.

The worker layer is the live design. `core` dispatches commands; the worker executes them.
Orchestration — policy, CI wait, the review key, and publication — is in
[review-pipeline.md](./review-pipeline.md).

`core` roles are `api` and `orchestrator`. `ROLE=worker` is rejected. The model
worker starts from the worker image. `MIRA_PROCESS=worker` is not a core role.

## 1. Boundaries

The **worker** is an executor. It receives a command with the full context, runs one model task,
and returns a result. It does not decide whether work is needed and it does not publish.

| Concern | Owner | Notes |
| --- | --- | --- |
| Triggers: webhook, ChatOps parsing | `core` (`api`) | unchanged |
| Policy resolution, route and model choice | `core` | the command pins `route` and `model` |
| Idempotency, `seen`/`record`, ignore list | `core` + DB | the worker never opens a DB |
| CI wait, presence ack, CI evidence (traces) | `core` | evidence travels in the command |
| MR snapshot, discussions, diff SHAs | `core` (GitLab read) | travels in the command |
| Read-only checkout by SHA, repo rules (`AGENTS.md`, `.cursor/rules`) | worker | read-only repo credential |
| Canonical diff `git diff base...head` | worker | from its checkout, using `diffRefs` |
| Partition, prompt rendering, model call, findings validation, aggregate, normalize | worker | pure execution |
| Publication to GitLab, approve/unapprove, description PATCH | `core` | from the result |
| "Review unavailable" note | `core` | from a `failed` result |

### Harness

The worker loads the harness once at startup from `MIRA_HARNESS_DIR` (the image's `harness/` when unset). Each command selects a pack by model id. Startup checks that the default pack fits `WORKER_ENGINE`. A pack that does not list that engine returns `invalid-command` (`code: model`) and does not call the model. Format: [harness.md](../03-reference/harness.md). The `cli` engine runs a command from the pack. Published CLI images: [ADR 003](./adr/003-worker-api-and-cli-images.md).

## 2. Flow

```mermaid
flowchart LR
    subgraph core[core processes]
        API[api: webhook, note hook]
        ORC[orchestrator]
        DB[(Postgres)]
    end
    subgraph bus[RabbitMQ]
        IN[[mira.review intake]]
        CMD{{mira.worker.commands}}
        RQ[[mira.worker.route.ROUTE]]
        RES{{mira.worker.results}}
        RCQ[[mira.core.results]]
    end
    subgraph worker[worker process, one route]
        W[worker runtime]
        H[handler by kind]
        L[LlmRunner adapter]
        WS[read-only checkout]
    end
    GL[(GitLab)]
    LLM[(model engine)]

    API --> IN
    IN --> ORC
    ORC <--> DB
    ORC -- read MR, CI, threads --> GL
    ORC -- command --> CMD --> RQ --> W
    W --> H --> L --> LLM
    H --> WS -- git fetch by SHA --> GL
    W -- result --> RES --> RCQ --> ORC
    ORC -- publish --> GL
```

One task:

1. `api` puts an intent on the intake queue (today `ReviewJob` on `mira.review`).
2. `orchestrator` applies policy, CI wait, and idempotency. It collects the context and records
   the command as dispatched, then publishes it with confirms.
3. The worker validates the envelope and checks the deadline. It checks out `repo.headSha`,
   runs the handler for `kind` through `LlmRunner`, publishes the result with confirms, then acks.
4. `orchestrator` takes the first terminal result per `commandId` and checks the result's
   `headSha` against the current MR head. It then publishes to GitLab and records state.

## 3. Folder structure

```
src/
├── contracts/                    # wire types core <-> worker; pure, imports nothing from src/
│   └── worker/
│       ├── envelope.ts           # schemaVersion, kind, commandId, attempt, route, model, deadlineAt
│       ├── context.ts            # TargetRef, RepoRef (diffRefs), MrSnapshot, PolicySnapshot, ThreadMessage, CiEvidence
│       ├── commands.ts           # ReviewCommand | DescribeCommand | ReplyCommand
│       ├── results.ts            # WorkerResult, WorkerFailure, TokenUsage
│       ├── review-output.ts      # ReviewResult, Finding (moved from core/domain)
│       ├── codec.ts              # encode/decode, version and size checks
│       └── *.test.ts
├── core/                         # state, decisions, publication (slimmed by the core workstream)
│   ├── orchestrator/             # prepare -> dispatch; onResult -> publish -> record
│   ├── dispatch/                 # build a command from context; command ledger rules
│   └── ...                       # chatops, ci, policy, presence, routing, idempotency, operator
├── worker/                       # NEW layer: stateless executor
│   ├── ports/
│   │   ├── llm.ts                # LlmRunner, LlmTask, LlmOutcome, LlmCapabilities
│   │   ├── workspace.ts          # RepoWorkspace: open(repo, signal) -> { dir, diff, readRules, dispose }
│   │   ├── harness.ts            # HarnessCatalog: pack for a model, revision
│   │   ├── tools.ts              # ToolCatalog (model-facing MCP)
│   │   └── transport.ts          # CommandSource, ResultSink, Clock, Logger
│   ├── runtime/
│   │   ├── worker-loop.ts        # take -> execute -> publish result -> ack
│   │   ├── execute.ts            # deadline, AbortController, workspace lifecycle, result envelope
│   │   ├── registry.ts           # kind -> handler; unknown kind -> invalid-command result
│   │   └── classify-failure.ts   # transient | permanent | deadline | stale-input | invalid-command
│   ├── handlers/
│   │   ├── review/               # handle-review, partition, prompt, validate-findings, aggregate, normalize
│   │   ├── describe/             # handle-describe, prompt, output cleanup (fence strip)
│   │   └── reply/                # handle-reply, prompt, thread formatting
│   └── shared/                   # render-template, strip-fence, repo-rules tail
├── adapters/
│   ├── llm/                      # NEW: LlmRunner implementations
│   │   ├── openai/               # openai SDK, any OpenAI-compatible API (DeepSeek, gateways)
│   │   ├── cursor/               # @cursor/sdk agent on the checkout, read-only tools
│   │   ├── anthropic/            # @anthropic-ai/sdk messages
│   │   ├── opencode/             # @opencode/sdk embedded session, shell denied
│   │   ├── cli/                  # generic CLI engine
│   │   └── contract/             # shared adapter contract suite and sanitized fixtures
│   ├── workspace/git/            # read-only checkout (fresh | mirror), credential via askpass, env allowlist
│   ├── harness/fs/               # filesystem reader for MIRA_HARNESS_DIR
│   ├── queue/rabbit/
│   │   ├── worker-topology.ts    # exchanges, queues, DLX, confirms helper
│   │   ├── worker-command-consumer.ts   # worker side
│   │   ├── worker-result-publisher.ts   # worker side
│   │   ├── worker-command-publisher.ts  # core side
│   │   └── worker-result-consumer.ts    # core side
│   └── ...                       # vcs/gitlab, store/postgres, publisher, i18n, tools/mcp
├── config/
│   └── worker.ts                 # worker env: route, engine, model allowlist, repo credential, limits
└── entrypoints/
    ├── main.ts                   # core roles: api | orchestrator
    └── worker/
        ├── main.ts               # worker composition root (one route per process)
        └── providers.ts          # ENGINE_FACTORIES: engine name -> LlmRunner factory
```

Repository data the worker image ships: `harness/`, `schema/findings.schema.json`.
The core image ships `locales/` and no model SDKs. Core does not read the harness.
The review key is `review.v5` plus a CI suffix ([harness.md](../03-reference/harness.md)).

## 4. Dependency rules

| From \ to | `contracts` | `core` | `worker` | `adapters` | `config` |
| --- | --- | --- | --- | --- | --- |
| `contracts` | yes | no | no | no | no |
| `core` | yes | yes | **no** | no | no |
| `worker` | yes | **no** | yes | no | no |
| `adapters` | yes | ports only | ports only | yes | no |
| `entrypoints` | yes | yes | yes | yes | yes |

Lint enforces the table: `no-restricted-imports` per directory (phase 1 of the `worker` workstream).
Pure helpers that both sides need (glob matching) are copied during migration. After the
`core` workstream finishes, each helper has one owner.

## 5. Command contract (schema v2)

Every message is JSON with `schemaVersion: 2`. The command never carries credentials.
Exact types are in [worker-contract.md](../03-reference/worker-contract.md). The sketch below
shows the shape; where it differs, the reference wins.

```ts
interface WorkerCommandBase<K extends WorkerKind, P> {
  schemaVersion: 2;
  kind: K;                       // 'review' | 'describe' | 'reply'
  commandId: string;             // stable per logical task; redelivery keeps it
  attempt: number;               // 1-based; core bumps it on a deliberate retry
  issuedAt: string;              // ISO-8601
  deadlineAt: string;            // the worker does not start after this; aborts at it
  route: string;                 // pinned pool (route catalog)
  model: string;                 // pinned model on that route
  target: { projectId: string; projectPath: string; mrIid: number; headSha: string };
  repo: {
    httpUrl: string;             // no userinfo
    diffRefs: { baseSha: string; startSha: string; headSha: string };
    sourceBranch: string;
    targetBranch: string;
  };
  mr: { title: string; description: string; author?: string; changedFiles: ChangedFile[] };
  policy: {
    locale: 'ru' | 'en';
    strictness: Strictness;
    ignoredGlobs: string[];
    maxFindings: number;         // chunk budget and attempts stay in the harness pack
  };
  payload: P;
}

type ReviewCommand = WorkerCommandBase<'review', {
  trigger: TriggerKind;
  mode: 'standard' | 'full';
  ci?: CiContext;                // status + failed-job excerpts collected by core
}>;

type DescribeCommand = WorkerCommandBase<'describe', {
  request: ThreadMessage;        // the note that asked for the rewrite
  thread: ThreadMessage[];
}>;

type ReplyCommand = WorkerCommandBase<'reply', {
  channel: 'thread' | 'root';
  discussionId?: string;
  question: ThreadMessage;       // the note mentioning the bot
  thread: ThreadMessage[];       // oldest first, roles mira | user
  ci?: CiContext;
}>;
```

Result:

```ts
interface WorkerResultBase<K extends WorkerKind, O> {
  schemaVersion: 2;
  commandId: string;
  kind: K;
  attempt: number;
  route: string;
  model: string;
  headSha: string;               // the SHA actually checked out
  workerId: string;
  startedAt: string;
  finishedAt: string;
  adapter: { name: string; version: string };
  harnessRevision: string;      // <pack>@<sha8>; empty when no prompt was rendered
  usage?: TokenUsage;
  outcome:
    | { status: 'succeeded'; output: O; degradations: string[] }
    | { status: 'failed'; failure: WorkerFailure };
}

interface WorkerFailure {
  class: 'transient' | 'permanent' | 'deadline' | 'stale-input' | 'invalid-command';
  code: string;                  // e.g. auth, model, network, output, checkout
  message: string;               // redacted, no raw model output
}

// outputs: review -> ReviewResult; describe -> { description: string }; reply -> { body: string }
```

Limits: the codec rejects a command over 1 MiB (CI excerpts and threads are truncated by `core`
before encoding). An unknown `schemaVersion` or `kind` produces an `invalid-command` result,
not a silent drop.

## 6. RabbitMQ topology and delivery

| Piece | Value |
| --- | --- |
| Command exchange | `{prefix}.worker.commands`, `direct`, durable; routing key = route |
| Route queue | `{prefix}.worker.route.{route}`, durable, `x-dead-letter-exchange: {prefix}.worker.dlx` |
| Result exchange | `{prefix}.worker.results`, `direct`, durable |
| Result queue | `{prefix}.core.results`, consumed by `orchestrator` |
| Dead letters | `{prefix}.worker.dlx` -> `{prefix}.worker.dead`; for messages that cannot be decoded at all |
| Publish | persistent, `contentType: application/json`, `messageId = commandId`, `mandatory`, publisher confirms (both sides) |
| Consume | `prefetch = WORKER_CONCURRENCY` (default 1); ack only after the result publish is confirmed |

Semantics:

- **At least once.** A crash before ack redelivers the command; the model runs again. `core`
  keeps the first terminal result per `commandId` and ignores later duplicates.
- **No worker-side retry.** A failure becomes a `failed` result with a class. `core` decides
  whether to re-dispatch with `attempt + 1` (bounded backoff) or to publish an unavailable note.
- **Lost results.** `core` stores each dispatched command with its deadline. A sweeper
  re-dispatches or fails commands with no result after `deadlineAt` plus a grace period.
- **Stale input.** If `repo.headSha` cannot be fetched, the worker returns `stale-input`.
  `core` drops a result whose `headSha` is no longer the MR head (no publication, no approve).

## 7. Worker execution lifecycle

```mermaid
sequenceDiagram
    participant Q as route queue
    participant R as runtime
    participant WS as RepoWorkspace
    participant H as handler
    participant L as LlmRunner
    participant S as ResultSink
    Q->>R: command
    R->>R: decode, version, deadline check
    R->>WS: open(repo, signal)
    WS-->>R: dir, diff, rules
    R->>H: handle(command, workspace, signal)
    H->>L: run(task)
    L-->>H: text or json, usage
    H-->>R: output, degradations
    R->>WS: dispose()
    R->>S: publish(result) with confirm
    R->>Q: ack
```

- One `AbortController` per command, fired at `deadlineAt` or on shutdown. On SIGTERM the worker
  stops taking commands and lets running ones finish until the deadline. It does not ack an
  unfinished command.
- The workspace is disposed in `finally`. On startup the worker removes stale workspaces
  under its root, so a crash does not leak clones.
- `review` keeps today's behavior: partition the diff, run units, tolerate partial failures as
  degradations, aggregate, normalize. The ignore list (DB) is applied by `core` at publication.

## 8. LLM port and adapters

`LlmRunner.run(task)`. Capabilities found in the installed SDKs:

| Capability | `openai` 7.x | `@anthropic-ai/sdk` 1.x | `@cursor/sdk` 1.6 | `@opencode/sdk` 2.5 |
| --- | --- | --- | --- | --- |
| JSON output | `response_format` json_schema / json_object | `output_config.format` json_schema | `send({ outputSchema })` when the task carries an object schema | none: parse text (generate takes only a prompt) |
| Workspace | no (prompt carries diff and rules) | no | `local.fs`: read-only checkout tree; `local.cwd` is a per-run state dir | `location.directory` = checkout; project config and instructions disabled |
| Tools | `ToolCatalog` loop in adapter | `ToolCatalog` loop in adapter | `read`, `grep`, `glob`, `ls` only; MCP, shell, web, task off | none: `sessions.generate` is one request; every action denied |
| Abort | `signal` | `signal` | `run.cancel()` from a timer | request `signal` + `sessions.interrupt` |
| Retries off | `maxRetries: 0` | `maxRetries: 0` | `local.enableAgentRetries: false` | not configurable: the host retries transient errors inside `generate`; the deadline bounds it |
| Key per call | `apiKey: async () => key` | `apiKey: async () => key` | explicit `apiKey` string, read per run (fresh agent) | `credential.create` on rotation; never in `process.env` |
| Child processes | none | none | no host tools under `fs`; worker vars scrubbed from `process.env` at startup | PTY and git copy `process.env`; worker vars scrubbed at startup, shell denied |

Rules for every adapter:

- set the timeout from the command deadline;
- no hidden retries;
- read the API key on each call (see the next paragraph for the source);
- report usage;
- redact errors with `observability/redact`;
- never pass worker secrets into a child process environment (the worker entrypoint removes every WORKER_*, MIRA_* and RABBIT_* variable from process.env at startup, `child-env.ts`).

The worker has no `/admin/secrets` endpoint. It reads credentials from the environment or from
`*_FILE` paths re-read on each call, so a mounted secret can be rotated without a restart.

## 9. Configuration per process

| Process | Needs | Must not have |
| --- | --- | --- |
| `api` | `RABBIT_URL`, GitLab token, DB | LLM keys |
| `orchestrator` | `RABBIT_URL`, GitLab token (read + write), DB | LLM keys, `git` |
| `worker` | `RABBIT_URL`, `WORKER_ROUTE`, `WORKER_ENGINE`, the key for that engine, read-only repo credential (`read_repository`), `WORKSPACE_ROOT`, optional `MIRA_HARNESS_DIR` | DB URL, GitLab write token, other engines' keys |

## 10. Adding a command kind

1. Add the command and output types in `src/contracts/worker/` and bump nothing if the change
   is additive (a new `kind` is additive; changing a field is a new `schemaVersion`).
2. Add `src/worker/handlers/<kind>/` and register it in `runtime/registry.ts`.
3. Add the producer in `core/dispatch/` and the publication branch in `core/orchestrator/`.
4. Add the prompt files in the harness pack and contract tests with a fake `LlmRunner`.

## Related

- [overview.md](./overview.md) — current hexagon and roles
- [review-pipeline.md](./review-pipeline.md) — current pipeline (legacy until cutover)
- [../01-concepts/typed-review-workers.md](../01-concepts/typed-review-workers.md) — route pools; its layout section is replaced by this document
