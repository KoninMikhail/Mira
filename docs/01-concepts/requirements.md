# Requirements and constraints

This document records **what** Mira must do from a product and operations point of view.
Integration, configuration, and implementation details are in [../04-architecture/](../04-architecture/README.md)
and [../03-reference/](../03-reference/README.md).

## 1. Functional requirements

### FR-1. Detecting MR events

- **FR-1.1.** By default, review the **initial MR state**: creation of a non-draft MR
  (`action=open`) and the `draft → ready` transition. Later pushes (fixes for comments)
  do **not** start an automatic review — this reduces noise and cost.
- **FR-1.2.** Support a manual review restart via a command in an MR comment
  (`@mira review`) — it always reviews the current commit, even if auto-review on push
  is off, including after the MR is closed or merged.
- **FR-1.3.** Make the set of auto-triggers **configurable** per project
  (`review_on`): default `[open, ready, manual]`; optionally add `push`
  (review every new commit, with debounce) for critical repositories, or reduce
  it to `[manual]`.
- **FR-1.4.** Ignore insignificant events (label changes, reviewer assignment,
  title changes) and system events (`system: true`), except the ones
  we care about.

### FR-2. Gathering context

- **FR-2.1.** Obtain the MR diff, the list of changed files, and MR metadata (title,
  description, branches, author, target branch).
- **FR-2.2.** ~~Resolve an external task-card link.~~ Withdrawn. The statement of intent is the MR title and description.
- **FR-2.3.** ~~Fetch acceptance criteria from a task tracker.~~ Withdrawn.
- **FR-2.4.** Give the agent access to the repository on the MR branch (full or partial
  file context).
- **FR-2.5.** Optionally pull repository conventions (`.cursor/rules`, `AGENTS.md`,
  style guides) into the context.

### FR-3. Analysis (review)

- **FR-3.1.** Find potential **bugs and regressions** (logic, edge cases,
  null/errors, concurrency, resources).
- **FR-3.2.** Find **security** issues (injection, secrets in code, authorization).
- **FR-3.3.** Assess **fit to the stated intent**: whether the diff matches the MR
  title and description, and whether there is anything outside that scope.
- **FR-3.4.** Optionally — performance and maintainability (configurable strictness).
- **FR-3.5.** Emit **structured findings** according to the schema (severity, category,
  path, lines, description, suggestion) plus an overall verdict.
  Finding schema — [../03-reference/finding-schema.md](../03-reference/finding-schema.md).

### FR-4. Publishing the result

- **FR-4.1.** Publish a summary comment on the MR.
- **FR-4.2.** Where possible — inline comments on specific diff lines.
- **FR-4.3.** **Idempotency:** on a re-run, update/close the bot's previous
  remarks and do not duplicate them.
- **FR-4.4.** ~~Duplicate a short summary on a task card.~~ Withdrawn.
- **FR-4.5.** Mark skips/degradations ("failed to fetch file X").

> On the current phase (MVP) the publisher runs in **dry-run** — findings are written to
> the log and are not published to GitLab. See [domain-glossary.md](./domain-glossary.md).

### FR-5. Management and configuration

- **FR-5.1.** Connected projects are those whose webhook reaches Mira: hand-made, or registered by Mira where the bot is Maintainer.
- **FR-5.2.** Configure file filters (ignore lock files, generated code, binaries).
- **FR-5.3.** Configure strictness thresholds and the set of enabled finding categories.
- **FR-5.4.** Configure the Cursor model and limits (timeouts, max diff size).
- **FR-5.5.** Prompt templates — versioned and overridable per project.

## 2. Non-functional requirements

| Code | Requirement | Target / note |
| --- | --- | --- |
| NFR-1 | Latency | ≤ 3–5 min until the review is published for an average MR |
| NFR-2 | Throughput | Parallel processing of N MRs (configurable worker concurrency) |
| NFR-3 | Reliability | Queue with retries and backoff; one job failing does not take down the service |
| NFR-4 | Idempotency | Guaranteed at the `(MR, commit SHA)` level |
| NFR-5 | Observability | Structured logs, metrics, correlation by `run_id`/`agent_id` |
| NFR-6 | Security | Secrets outside VCS; minimal token scopes; workspace isolation |
| NFR-7 | Code confidentiality | Code goes only to the chosen Cursor engine; egress control |
| NFR-8 | Cost | Control of model token spend: diff-size limits, dedup, cache |
| NFR-9 | Portability | Container deployment; not tied to a specific host OS |
| NFR-10 | Extensibility | A new VCS/tracker/engine is added as an adapter without core changes |

## 3. Constraints

- **C-1.** **No GitLab CI/CD pipelines.** Triggers and orchestration live outside `.gitlab-ci.yml`.
- **C-2.** A dedicated server with the Cursor CLI installed is the target runtime.
- **C-3.** GitLab is self-hosted (`gitlab.ai-referent.ru`), internal network.
- **C-4.** Publishing comments on an MR goes through **GitLab REST under the bot token**
  of a dedicated Mira account (not through read-only MCP). See [roadmap.md](./roadmap.md) Q-1.
- **C-5.** Mira does not call a task tracker. Rotatable secrets are the model key and the GitLab token.
- **C-6.** The agent's access to the internet/external models is limited by the security policy
  (egress to the Cursor API is agreed — see [../05-operations/security.md](../05-operations/security.md)).

## 4. Assumptions

- **A-1.** The server can keep running Node, containers, and git on the worker image.
  The core image does not include git.
- **A-2.** A GitLab service account/deploy token can be created with repository read
  and (after agreement) the right to write comments on MRs.
- **A-3.** A **webhook** can be configured on GitLab projects/groups (a webhook is not a pipeline;
  constraint C-1 is not violated).
- **A-4.** The worker image has a model key (`WORKER_LLM_API_KEY` or
  `WORKER_LLM_API_KEY_FILE`) for the configured provider. Core does not hold that key.
- **A-5.** ~~A team convention links every MR to a task card.~~ Withdrawn. The MR title and description carry the intent.

## 5. Dependencies

- **D-1.** The worker image can reach its model provider. Core does not call the model.
- **D-2.** GitLab API (read; write — by agreement) and webhooks.
- **D-3.** ~~A task-tracker API.~~ Withdrawn.
- **D-4.** Infrastructure: containers, a state store (SQLite/Postgres),
  optionally a queue broker (RabbitMQ).

## 6. Open questions (summary)

The key forks **Q-1…Q-7 are closed** — the decisions are recorded in [roadmap.md](./roadmap.md).
Remaining operational clarifications (the bot account's role in GitLab, the exact `branch_regex`)
do not block the start.

## Related materials

- Product overview and boundaries — [overview.md](./overview.md)
- Glossary — [domain-glossary.md](./domain-glossary.md)
- Roadmap — [roadmap.md](./roadmap.md)
- Architecture — [../04-architecture/overview.md](../04-architecture/overview.md)
