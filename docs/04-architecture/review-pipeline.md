# Review pipeline

This document describes the lifecycle of **one** `ReviewJob`. `core` prepares it and
dispatches a `review` command. The worker checks out, renders the prompt, calls the
model, aggregates, and normalizes, then returns a `ReviewResult`. `core` publishes
that result and records the review key.

Implementation: `createReviewPipeline` in `src/core/orchestrator/pipeline.ts` (dispatch).
The model handler is `src/worker/handlers/review/handle-review.ts`. The core intake
loop is `runWorker` in `src/core/orchestrator/worker.ts`; it does not run the model.

> Architecture context — [overview.md](./overview.md).
> Triggers and enqueue — [triggers.md](./triggers.md).
> Decomposition into units — [decomposition-context-budget.md](./decomposition-context-budget.md).

## Stage diagram (phase 0–1)

```mermaid
flowchart TD
    S[ReviewJob from the queue] --> POL[Policy + review.v5]
    POL --> CONFLICT{Auto-review with confirmed conflict?}
    CONFLICT -->|yes| HOLD[Post conflict notice and persist wait]
    HOLD -->|resolved| CI
    CONFLICT -->|no| CI{required CI?}
    CI -->|running| ACKW[WAIT ack, no seen]
    ACKW --> RQ[resume from Postgres on webhook or deadline]
    CI -->|green / red / none / timeout| KEY["ReviewKey + ci.kind"]
    CI -->|manual/chatops / no reader| KEY2[ReviewKey without a ci tag]
    KEY --> P1{StateStore.seen?}
    KEY2 --> P1
    P1 -->|yes, auto-trigger| END0[skip]
    P1 -->|yes + chatops/manual| RERUN[re-review]
    P1 -->|no| ACKS[START ack, if there was CI]
    RERUN --> ACKS
    ACKS --> P3[dispatch review command]
    P3 --> PP{worker: partition<br/>any units?}
    PP -->|no| EMPTY[verdict ok, empty findings]
    PP -->|yes| P5[worker: prompt + model<br/>per unit]
    P5 --> AG[worker: aggregate]
    AG --> P6[worker: normalize]
    P6 --> P8[core: Publisher.publish]
    P8 --> P9[StateStore.record]
    EMPTY --> P8
    P9 --> P10[cleanup workspace]
    P10 --> END2[Done]
    P5 -. unit error .-> DEG[degradation note,<br/>the other units continue]
    DEG --> AG
```

### Step order in code

| # | Step | Module | Note |
| --- | --- | --- | --- |
| 1 | Policy → base `promptVersion` `review.v5` | `pipeline.ts` | No prompt or profile fingerprint; the CI suffix is folded in later |
| 2 | Presence / CI classify | `core/ci` | WAIT → ack + exit without `record`. See [presence-and-ci-wait.md](./presence-and-ci-wait.md) |
| 3 | `ReviewKey` + `ci.kind`, then `store.seen` | `adapters/store/` | red→green is a different key |
| 4 | START ack | `core/presence` | Only if not yet `seen` |
| 5 | CI evidence on the command | `core/ci/failures/` | Traces only when red; core does not check out |
| 6 | Dispatch a `review` command | `src/core/dispatch/` | After presence, CI, and the review key |
| 7 | Checkout, prompt, model call | `src/adapters/workspace/git/`, `src/worker/handlers/review/`, `src/adapters/llm/` | Worker; returns a `ReviewResult` |
| 8 | Aggregate and normalize | `src/worker/handlers/review/` | Dedup, worst verdict, globs, cap |
| 9 | `publisher.publish` / `store.record` | publisher + store | Core, from the `ReviewResult` |
| 10 | Dispose the checkout | worker workspace | The worker removes the directory; core has no workspace |

> **Not implemented in the MVP pipeline:** an explicit check that “the bot is
> enabled for the project” (a project is enabled when its webhook reaches Mira (hand-made or auto)); running units in parallel.

**Presence / CI wait** (before `seen` with a ci tag): if `VcsCiReader` is wired
in and the trigger is not `manual`/`chatops`, the pipeline classifies the SHA's
required jobs and either publishes a WAIT ack and exits without `record`, or
folds the outcome into the key, checks `seen`, and on a new key publishes a
START ack. Red CI is added to `ReviewContext` as evidence, including for explicit
reviews that skip waiting. Details —
[presence-and-ci-wait.md](./presence-and-ci-wait.md).

## Worker execution

`core` reads MR metadata and CI evidence, then dispatches a `review` command.
It does not check out git and it does not call the model. The worker:

1. Checks out `headSha` read-only (`src/adapters/workspace/git/`) and builds the canonical diff.
2. Renders the pack prompt and partitions the diff (`src/worker/handlers/review/`). Chunk budget (`review.maxChunkTokens`, `review.estimate`) and attempts (`review.attempts`) come from the harness pack ([harness.md](../03-reference/harness.md)).
3. Calls the model through an SDK adapter (`src/adapters/llm/`).
4. Validates findings against the schema in
   [../03-reference/finding-schema.md](../03-reference/finding-schema.md), then aggregates and normalizes.
5. Returns a `ReviewResult`. The worker disposes the checkout. It does not publish.

`core` publishes that result, logs `review.harness` (`command_id`, `model`, `harness_revision`), and records the review key. The harness revision is not part of the key. See
[worker-layer.md](./worker-layer.md).

**Unit error handling:** a failed unit does not fail the whole command. The unit
ID goes into `skippedUnitIds`; the aggregator adds a degradation “Skipped review
units: …”. If **every** unit failed, `core` publishes the unavailable-review
note instead of an empty `ok` verdict.

## Aggregate and Normalize

Both steps run in the worker (`src/worker/handlers/review/`), before the `ReviewResult` returns to `core`.

### Aggregate (`aggregateResults`)

- **Findings:** union with dedup on the signature `category|filePath|message`
  (at the aggregate stage — before the fingerprint).
- **Verdict:** the worst by rank (`blockers` > `risks` > `ok`).
- **Summary:** unit summaries concatenated with `[Unit N]` prefixes.
- **Degradations:** union from every unit + skipped units.

### Normalize (`normalizeFindings`)

After aggregate, before publish:

1. Drop by `ignoredGlobs` (a second filter on finding paths).
2. The `strictness` threshold: `strict` and `balanced` keep every level
   (`critical` / `major` / `minor`); `lenient` keeps only `critical`/`major`.
3. Dedup by `findingFingerprint` (`category|filePath|message` → SHA-256).
4. Cap: `DEFAULT_MAX_FINDINGS = 50` (top by severity).

Drop counters go to the `review.normalized` log (`dropped.byGlob`, …).

## Publisher (MVP: dry-run)

`LogPublisher` (`src/adapters/publisher/log/`) writes a structured log with the
verdict, summary, and findings — **without writing to GitLab**.

Target publishing (phase 2):

- an MR summary comment with the HTML marker `<!-- mira:summary:… -->`;
- inline discussions with `<!-- mira:finding:<fingerprint> -->`;
- idempotent create/update/resolve via `GitLabPublisher`;
- advisory bot approval only on an `ok` verdict with acceptable CI and mergeability;
- a [readiness watch](presence-and-ci-wait.md) to refresh CI, conflicts and the bot's
  approval after publication without re-running the model.

## Idempotency

### Run key (`ReviewKey`)

Extends `JobKey` (`projectId`, `mrIid`, `headSha`) with behavior versions:

| Field | MVP value | Purpose |
| --- | --- | --- |
| `promptVersion` | `review.v5`, plus a CI suffix (`+ci.green` / `+ci.red`) when CI was classified | Pipeline behavior version. No prompt or profile fingerprint; a harness edit does not change the key |
| `partitionVersion` | `single.v1` | A change of the split algorithm → re-review |

Check: `StateStore.seen(key)` before the heavy work. Write: `record(key, result)`
after a successful publish.

The SQLite query (`MR_REVIEW`) matches all five key fields.

### Queue vs store

| Mechanism | Key | When |
| --- | --- | --- |
| `RabbitQueue.enqueue` | `JobKey` (no versions) | Dedup of **pending** jobs |
| `StateStore.seen` | full `ReviewKey` | Dedup of **finished** reviews |

A repeat webhook/poll for the same SHA after a successful `record` →
`review.skip.seen`.
`@mira review` (`chatops`) and the CLI (`manual`) bypass `seen` and overwrite
the result (`review.rereview`). They also run on a closed or merged MR;
automatic triggers skip that MR as stale.

### Finding fingerprint (publishing)

`findingFingerprint` = SHA-256(`category|filePath|message`). **Not tied to the
line number** — lines shift between commits.

Used in:

- `normalizeFindings` — dedup before publish;
- `SqliteStateStore.record` — the `FINDING_RECORD` table;
- the future `GitLabPublisher` — markers on the MR.

User ignore: `@mira ignore <fingerprint>` → `IgnoreStore` (implemented in the
SQLite store; command ingress — phase 2).

```mermaid
flowchart TD
    NEW[New findings after normalize] --> M[Match against published<br/>by fingerprint]
    M --> A{match?}
    A -->|new| CREATE[Create discussion]
    A -->|still valid| KEEP[Keep]
    A -->|gone| RESOLVE[Resolve thread]
    CREATE --> SUM[Update summary comment]
    KEEP --> SUM
    RESOLVE --> SUM
```

> The publish algorithm is the **target** for phase 2; the MVP stops at `record` + log.

## Degradation strategy

The pipeline **does not throw** for typical partial failures — the job still
finishes with degradation notes in `ReviewResult.degradations`:

| Situation | MVP behavior |
| --- | --- |
| All files ignored / empty diff | `units.length === 0` → verdict `ok`, summary “No reviewable changes” |
| Model error on a unit | The unit goes into `skippedUnitIds`, the rest are still processed |
| Every unit failed (no working key) | Unavailable-review note; not an empty “OK / 0 findings” |
| Checkout / store / publish infra error | The worker reports failure; `core` does not `record` a success |

**Infrastructure errors** (checkout in the worker, `record` in core) do not
become a successful review. The command can be retried (at-least-once).

**Invalid model output:** the worker validates findings and treats a total
failure as a unit error → the degradation path.

## State store (MVP)

`SqliteStateStore` (`src/adapters/store/sqlite/`):

- **`MR_REVIEW`** — the fact of processing `(project, mr, sha, prompt_version, partition_version)`,
  verdict, summary, timestamp.
- **`FINDING_RECORD`** — finding fingerprints for analytics and future
  idempotent publishing.
- **`IGNORE_LIST`** — fingerprints silenced via ChatOps.

## Sequence diagram (happy path)

```mermaid
sequenceDiagram
    autonumber
    participant Q as RabbitQueue
    participant C as core pipeline
    participant ST as StateStore
    participant GL as GitLab Reader
    participant W as model worker
    participant PUB as Publisher

    Q->>C: ReviewJob
    C->>ST: seen(ReviewKey)?
    ST-->>C: false
    C->>GL: MR metadata and CI evidence
    C->>W: review command
    W->>W: checkout, partition, model, aggregate, normalize
    W-->>C: ReviewResult
    C->>PUB: publish
    C->>ST: record(ReviewKey, result)
```

## Guarantees

- **At-least-once** enqueue (poll/webhook) + **idempotent** `seen/record`
  = safe under retries.
- The worker disposes its checkout after the command. `core` does not keep a workspace.
- A repeat auto-trigger on the same `ReviewKey` does not change the observable
  result (`review.skip.seen`). An explicit `@mira review` / CLI
  (`chatops`/`manual`) runs the pipeline again and updates the store record and
  the publication.

## Related material

- Policy config (`strictness`) —
  [../03-reference/policy-config.md](../03-reference/policy-config.md).
  Chunk budget and attempts come from the harness pack
  ([harness.md](../03-reference/harness.md))
- Presence / CI wait — [presence-and-ci-wait.md](./presence-and-ci-wait.md)
- Pipeline hook metrics — [../05-operations/observability.md](../05-operations/observability.md)
