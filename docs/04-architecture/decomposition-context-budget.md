# Review decomposition and the context budget

A large MR cannot be reviewed reliably as “one chunk”: the diff may not fit in
the model's context window, cost goes up, and accuracy goes down. Mira
**splits** `ReviewContext` into bounded **`ReviewUnit`s**, runs the engine
**per unit**, and **aggregates** the partial `ReviewResult`s into one.

The stage sits between the Context Builder and the Review Engine in the
pipeline — see
[review-pipeline.md](./review-pipeline.md).

## MVP vs the target state

| Capability | MVP (phase 0–1) | Target |
| --- | --- | --- |
| Decomposition mode | `decomposition.mode: 'single'` only | `commit-map`, `heuristic`, multi-task |
| External task axis | Not used | — |
| Size chunking | ✅ on **file** boundaries | + split by hunks for oversized files |
| `max_units` cap | ❌ not enforced | A unit limit + “did not fit” in the summary |
| Parallel units | ❌ sequential loop | `max_parallel_units_per_mr` |
| Synthesis pass | ❌ | A light cross-unit pass over the summaries |

Code: `src/worker/handlers/review/partition.ts`, `src/worker/handlers/review/aggregate.ts`.
Version in `ReviewKey`: `partitionVersion = 'single.v1'`.

## Data flow

```mermaid
flowchart LR
    CTX[ReviewContext] --> PART[partitionReview]
    PART --> U1[ReviewUnit unit-0]
    PART --> U2[ReviewUnit unit-1]
    PART --> UN[ReviewUnit unit-N]
    U1 & U2 & UN --> ENG[ReviewEngine.review]
    ENG --> AGG[aggregateResults]
    AGG --> RES[ReviewResult MR-level]
```

## Two decomposition axes (concept)

| Axis | What it splits | Why |
| --- | --- | --- |
| **Logical (by task)** | Not used. Mira does not load an external card | — |
| **Physical (by size)** | Diff inside a scope → chunks | Fit the Composer 2.5 context budget |

**The MVP implements only the physical axis** in mode `single`: one unit for
the MR, then chunks by the byte budget. There is no external task card.

### Target logical decomposition (not MVP)

```mermaid
flowchart TD
    MR[MR + diff] --> R{How to split the diff?}
    R -->|fits| ONE[One unit]
    R -->|oversized| MULTI[Chunks by file budget]
    R -->|commit map| CM[Group by commit message]
```

Strategies (future): `single` | `commit-map` | `heuristic`. Grouping by an
external card is not planned.

---

## Context budget (MVP)

### Model

Per agent run (one `ReviewUnit`):

```text
B_window (Composer 2.5)
  = B_system (pack system prompt + JSON schema)
  + B_intent (MR title and description)
  + B_diff (the injected chunk diff)     ← controlled by partition
  + B_context (files the agent reads itself in the checkout)
  + B_output (reserve for the findings JSON)
```

The MVP **hard-limits B_diff** with the harness pack, not project policy:

```yaml
# pack.yml
review:
  maxChunkTokens: 60000   # in estimate: bytes mode — the diff byte limit
  estimate: bytes         # bytes | tokenizer (tokenizer — later)
```

The worker copies `review.maxChunkTokens` and `review.estimate` into the partitioner.
Reference — [../03-reference/harness.md](../03-reference/harness.md).

`estimateContentSize` (`partition.ts`):

- `bytes` → `Buffer.byteLength(content, 'utf8')`;
- `tokenizer` → `ceil(bytes / 4)` (a rough estimate, reserved).

### What is dropped before partitioning

1. **Binary files** (`ChangedFile.isBinary`) are excluded.
2. **`ignoredGlobs`** — lockfiles, `dist/`, `*.min.js`, and so on (policy + `matchesAny`).
3. An empty / whitespace-only diff → **0 units** (pipeline → “No reviewable changes”).

---

## `partitionReview` algorithm (implemented)

A deterministic, reproducible order — it matters for idempotency
([review-pipeline.md](./review-pipeline.md)).

```text
partitionReview(context, { ignoredGlobs, budget }):
  eligibleFiles = changedFiles \ binary \ ignored_globs
  if empty → return []

  sections = parseDiffSections(unified diff)
    .filter(path ∈ eligible)
    .sort(path)                    // localeCompare — stable order

  bucket = [], size = 0
  for section in sections:
    sectionSize = estimate(section.content, estimate_mode)

    if sectionSize > maxChunk:
      flush bucket
      emit unit with ONLY this file (oversized — in full, degradation implicit)
      continue

    if size + sectionSize > maxChunk:
      flush bucket

    add section to bucket; size += sectionSize

  flush bucket
  return units with ids unit-0, unit-1, …
```

### Rules

| Rule | MVP |
| --- | --- |
| Do not split a hunk across units | ✅ sections = whole files from the diff |
| A whole file stays in one unit if it fits | ✅ |
| Oversized file (> maxChunk) | Its own unit with the **full** file (may exceed the budget) |
| Stability | Path sort + deterministic flush |
| `max_units` | 🔜 not implemented |

`parseDiffSections` splits the unified diff on `diff --git a/… b/…` markers.

### ReviewUnit

```typescript
// conceptually
{ id: 'unit-0', context: ReviewContext }  // a subset of the diff + changedFiles
```

Each unit carries a copy of the MR metadata (title, description, branches).

---

## Aggregation (`aggregateResults`)

Code: `src/worker/handlers/review/aggregate.ts`.

```mermaid
flowchart TD
    P1[Partial ReviewResult 1] --> AGG[aggregateResults]
    P2[Partial 2] --> AGG
    PN[Partial N] --> AGG
    AGG --> F[mergeFindings + dedup signature]
    F --> V[worstVerdict]
    V --> S[mergeSummaries]
    S --> D[mergeDegradations + skipped units]
```

### Merge rules (implemented)

| Field | Rule |
| --- | --- |
| **findings** | Union; dedup on `category\|filePath\|message` (not the fingerprint) |
| **verdict** | Worst: `blockers` > `risks` > `ok` |
| **summary** | One part — as is; several — `[Unit i] …` |
| **degradations** | Union + `Skipped review units: id1, id2` |

After aggregate the pipeline calls **`normalizeFindings`** — dedup is then by
**fingerprint** (SHA-256) for publishing and the store.

### Empty / failed units

- Every unit failed → a playful “I couldn't, refresh the keys” summary + an
  `engine-unavailable` degradation (no empty “OK / 0 findings” on the MR).
- Partial success → findings from the successful units + a degradation about
  the skipped ones.

---

## Cross-chunk bugs (the trade-off)

Splitting can hide a bug that spans files from different units.

| Mitigation | MVP | Target |
| --- | --- | --- |
| Grouping related files (module/directory) | 🔜 sort by path only | `group_by: module` |
| Synthesis pass over unit summaries | ❌ | `synthesis: true` in policy |
| Transparency in the summary | Partial — via `[Unit N]` prefixes | + an explicit “review was split” note |

---

## Parallelism

| Aspect | MVP | Target |
| --- | --- | --- |
| Units of one MR | Sequentially in the pipeline `for` loop | In parallel, limited by `max_parallel_units_per_mr` |
| Checkout | One `workspaceDir`, read-only for every unit | The same |
| Resource slots | `MAX_CONCURRENCY` per worker | A separate budget per MR |

---

## Idempotency and versions

- The split **must be deterministic** for a given `(MR, SHA, partition_version, policy)`.
- A finding's fingerprint **does not depend** on the unit number — it is tied
  to the content (`category|filePath|message`).
- Bumping `partition_version` (for example `single.v1` → `commit-map.v1`)
  invalidates previous `seen()` results and starts a re-review of the same SHA.

The constant in `main.ts`: `PARTITION_VERSION = 'single.v1'`.

---

## Behavior at different MR sizes

| MR size | MVP (`single`) |
| --- | --- |
| Small (diff < maxChunk) | 1 unit |
| Medium | Several units on file boundaries |
| File > maxChunk | 1 unit = the whole file (may exceed the budget) |
| All files ignored | 0 units → skip content |
| Very large MR | 🔜 no `max_units` — every eligible file becomes a unit (cost risk) |

> Target: when `max_units` is exceeded — priority units + a “did not fit”
> section in the summary.

---

## Configuration (guide)

MVP as typed. The chunk budget is the harness pack (`review.maxChunkTokens`, `review.estimate`). Decomposition mode stays in project policy:

```yaml
# pack.yml
review:
  maxChunkTokens: 60000
  estimate: bytes

# policy YAML
decomposition:
  mode: single          # the only supported mode
```

Extended target configuration (from the design doc, **not fully in code**):

```yaml
decomposition:
  by_task: commit-map
  max_units: 12
  max_parallel_units_per_mr: 3
  group_by: module
  synthesis: true
  partition_version: "part.v1"
```

Per-repo override — `.mira/config.yml` (see the policy merge in `core/policy/`).

---

## Related material

- Finding schema — [../03-reference/finding-schema.md](../03-reference/finding-schema.md)
