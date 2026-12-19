# Domain glossary

Domain terms of Mira Review Bot — **conceptually**, without TypeScript signatures.
Exact types, fields, and schemas are in [../03-reference/domain-types.md](../03-reference/domain-types.md)
and [../03-reference/finding-fingerprint.md](../03-reference/finding-fingerprint.md).

## External entities

### MR (Merge Request)

A merge request in GitLab. The unit a review is built around: diff, metadata,
comments. Identified by the pair `(project_id, mr_iid)`.

### Statement of intent

The MR title and description. Mira does not load an external task card. A `requirements`
finding is a gap against that statement, not against a tracker checklist.

### Review engine (Review Engine)

Cursor as the "brain" of the analysis: CLI headless (MVP) or SDK (prod). It receives
a `ReviewContext` and returns a `ReviewResult`. Behind a port — the implementation can change
without core edits.

### Adapter

An implementation of a port for a specific external system (`GitLabReader`,
`GitLabPublisher`, …). The core knows only the interface, not the API details.

### Publisher

The component that **publishes** the review result outward (MR comments, a summary,
inline discussions). Currently — **dry-run** via the log; in phase 2 — GitLab REST under
the bot account.

### Workspace

An isolated checkout of the repository at the MR head commit. Created for the duration of one
review job and deleted afterward. Gives the agent a reproducible file context.

## Review job and context

### JobKey

The idempotency anchor: a specific MR, **pinned to a specific head SHA**.
The same `(project, mr, sha)` is not reviewed again by the auto-trigger. An explicit
`@mira review` (and the CLI `manual`) is a forced re-review of the same SHA.

### ReviewJob

A unit of work in the queue: a `JobKey` plus origin metadata — **which trigger**
(`open`, `ready`, `push`, `chatops`, `poll`, `manual`) and when the job was enqueued.

### TriggerKind

The reason a job was enqueued. By default, automatically — only the initial
MR state (`open`, `ready`); pushes and a manual `@mira review` are configured separately.

### ReviewContext

Everything the engine needs to analyze **one MR or part of it**: MR metadata, the diff,
the list of changed files, optionally the linked `TaskCard`. Materialized in the
workspace (prompt, `context.json`, repository files).

### ReviewUnit

A slice of work after **decomposition** (partition). A large MR is cut into several
units by the context budget; the engine is called **for each unit**, and the results
are folded by the aggregator. In the MVP — a simplified "one unit per MR" mode with chunking
by size.

### ChangedFile

A description of one changed file in the MR: path, flags (new, deleted, binary,
rename).

## Analysis result

### Finding

A single reviewer remark: **severity**, **category**, file and lines, a short
**message**, optionally rationale, suggestion, and confidence. The building block
of the final report.

### Severity

How serious a finding is if ignored: `critical` → `major` →
`minor`. It affects the verdict, sort order, and filtering by **policy**
(project strictness). Noise, obvious facts, and unlikely risks (<5%) do not become
findings.

### Category

Classification of a finding: `bug`, `security`, `perf`, `requirements`, `maintainability`,
`style`. The `requirements` category is a mismatch with the MR title and
description, not a syntax error.

### Confidence

The engine's confidence in a finding: `high`, `medium`, `low`. Used to filter
noise and to set thresholds.

### Verdict

The overall assessment of the MR at the top level:

| Value | Meaning |
| --- | --- |
| `ok` | No critical problems found |
| `risks` | There are significant but non-blocking risks |
| `blockers` | There are blocking problems |

The verdict is the worst outcome across findings.

### ReviewResult

The full result of one run: **verdict**, a text **summary** for the summary
comment, a list of **findings**, and **degradations** notes (what could not be analyzed).

### Degradations

Explicit notes about skips: a binary file was skipped, invalid JSON from the
engine, a timeout of part of the analysis. The review continues with what
is available — the principle "degrade, do not fail".

## Pipeline: decomposition and post-processing

### Partition (decomposition)

Splitting an MR into `ReviewUnit`s before calling the engine: filtering ignored/binary files,
cutting by the **context budget** (diff/file size). In later phases — grouping
by tasks from the commit-map.

### Aggregate (aggregation)

Merging the results of several units into one `ReviewResult`: deduplicating findings,
choosing the **worst** verdict and criteria status, combining the summary.

### Normalize (normalization)

Post-processing of findings after the engine and aggregation: schema validation, path
glob filters, strictness thresholds (`lenient` hides `minor`), dedup by fingerprint,
sort by severity, a **cap** (upper bound on the number of published findings).

### Fingerprint (finding fingerprint)

A stable identifier of a finding's **meaning** — a hash of the normalized path, the rule/
message semantics, and the code anchor. It is **not** tied rigidly to a line number (lines
shift between commits). Needed for idempotent publishing: update an existing
comment instead of creating a duplicate; close the thread if the finding disappeared.

### Idempotency

Two levels:

1. **Run** — `(project, mr, sha)` (+ prompt/partition versions) is already in the state store →
   skip, unless force.
2. **Publishing** — match new findings to previously published ones by fingerprint;
   one summary comment is updated (edit), inline threads are created/closed
   idempotently.

### Policy (project policy)

Review settings for a specific GitLab project: whether the bot is enabled, `review_on` (triggers),
file filters, strictness, diff limits, prompt version. Applied on top of the
global config; **discovery** decides which projects are candidates at all (see [Discovery](#discovery)).

### Discovery

How Mira learns which projects to review. Since v1.1 a project is connected when its webhook reaches Mira: created by hand, or by Mira itself in projects where the bot is Maintainer (`MIRA_AUTO_WEBHOOK`). The policy file no longer lists projects.

## Modes and infrastructure terms

### Dry-run

A publishing mode **without writes** to external systems: findings and the summary go only to
a structured log. The current MVP uses dry-run; publishing to the MR is phase 2.

### State store

External state storage: which SHAs were already reviewed, fingerprints, metrics.
Lets workers stay stateless and scale horizontally.

### Queue

A buffer between the trigger (webhook, ChatOps) and the worker. The queue is RabbitMQ.

### Model call

The worker calls a model through an SDK adapter in `src/adapters/llm/` and
returns a `ReviewResult`. Core dispatches the command and does not run the model.

### MCP (Model Context Protocol)

Optional tools the model may call during review or a reply. Servers are declared
in a harness pack's `mcp:` list. Do not confuse it with Publisher:
comments on an MR go through the REST bot token.

### Agent review mode

One model call per merge request. The agent reads the change from the checkout
(`review.mode: agent`).

## Related materials

- Product overview — [overview.md](./overview.md)
- Requirements — [requirements.md](./requirements.md)
- Domain types (reference) — [../03-reference/domain-types.md](../03-reference/domain-types.md)
- Finding schema and fingerprint — [../03-reference/finding-fingerprint.md](../03-reference/finding-fingerprint.md)
- Pipeline (architecture) — [../04-architecture/overview.md](../04-architecture/overview.md)
