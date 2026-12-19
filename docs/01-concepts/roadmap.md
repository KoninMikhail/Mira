# Roadmap

Mira's development phases, risks, and accepted decisions. Task status for the
team lives on the MR; this file is strategy and exit criteria,
without per-task progress.

## 1. Phases

```mermaid
flowchart LR
    P0[Phase 0: PoC] --> P1[Phase 1: MVP]
    P1 --> P2[Phase 2: Webhook + publishing]
    P2 --> P3[Phase 3: Quality and idempotency]
    P3 --> P4[Phase 4: Scale and options]
```

### Phase 0 — PoC (prove the engine's value)

- A script: we set `project + mr_iid` by hand, pull the diff (local git), call the model with a reviewer prompt, and print `findings.json`.
- No publishing, queues, or database. The goal is to assess finding quality and cost.
- **Exit criterion:** on 5–10 real MRs the findings are meaningful and the format is stable.

### Phase 1 — MVP (autonomous, read-only GitLab, polling)

- Trigger: **polling** of open MRs (works with read-only access to GitLab).
- Engine: **CLI headless** behind the `ReviewEngine` port.
- Context: the diff.
- Decomposition: **simplified** — one task-scope + chunking by size (`by_task:
  single`), no synthesis pass.
- Output: **dry-run** — findings to the log (we do not write to the MR yet).
- State store: SQLite, idempotency by `(mr, sha)`.
- **Exit criterion:** it runs stably on the server, does not duplicate, metrics flow.

> Current progress lives on the MR, not in this file.

### Phase 2 — Webhook + publishing to the MR

- Trigger: **webhook** (MR + Note), polling as a safety net.
- Publishing to the MR: **GitLab REST write under the bot account** — a summary comment plus
  inline discussions, idempotently.
- ChatOps: `@mira review`, `@mira ignore <fp>`.
- **Exit criterion:** reaction within seconds, correct idempotent publishing.

### Phase 3 — Quality and resilience

- Switch the default engine to **SDK local**: distinguish errors, multi-pass
  analysis, better observability.
- **Full decomposition:** grouping by tasks (`commit-map`), parallel units,
  aggregation, an optional synthesis pass for large/multi-task MRs.
- Tune prompts/thresholds from accepted/dismissed metrics.
- A RabbitMQ queue, several workers, debounce, dead-letter, alerts.
- Per-repo `.mira/config.yml`, prompt versions.
- **Exit criterion:** a manageable false-positive rate and target latency under load.

### Phase 4 — Scale and optional capabilities

- A **cloud engine** for selected projects, if information security allows it.
- Optional **auto-fix** (the bot proposes a patch / opens an MR with fixes) — strictly
  limited by permissions and branches.
- Extend GitLab MCP to write for unification, if we decide to.
- A dashboard/Canvas of active reviews.

## 2. "Option → phase" matrix

| Decision | MVP (Ph1) | Ph2 | Ph3 | Ph4 |
| --- | --- | --- | --- | --- |
| Trigger | polling | webhook | webhook+poll | + |
| Engine | CLI (A) | CLI (A) | SDK (B) | +Cloud (C) |
| Publishing to the MR | none (dry-run) | REST write | REST write | +MCP write (W1) |
| Queue | RabbitMQ | RabbitMQ | RabbitMQ | RabbitMQ |
| State store | SQLite | SQLite | Postgres | Postgres |

## 3. Risks and mitigation

| Risk | Impact | Mitigation |
| --- | --- | --- |
| A change in the egress policy for the model API (Q-3 — currently allowed) | Would become a blocker for the review engine | Egress firewall only to the model API and GitLab; fallback plan — a self-hosted model; per-repo exceptions |
| High false-positive rate | Loss of trust | Strictness thresholds, confidence, ignore list, prompt iterations |
| Noise/duplicate comments | Team irritation | Idempotency by fingerprint, a summary comment, debounce |
| Large MRs / cost | Slow and expensive | Diff limit, chunking, run dedup, a fixed model |
| Weak statement of intent on the MR | The `requirements` check has little to score | The MR title and description are the intent |
| Prompt injection from the repo/MR | Manipulated output | A strict role, a deterministic Publisher, an agent without write |
| Write unavailable in GitLab MCP (Q-1) | Cannot publish through MCP | Direct REST under the bot token |
| GitLab/Cursor API limits | Failures under load | Rate-limit, backoff, queue, concurrency |

## 4. Key decisions (Q-1…Q-7)

All major forks are **closed**:

| # | Question | Decision |
| --- | --- | --- |
| Q-1 | How to publish to GitLab? | A **dedicated GitLab bot account** (Mira) for read/write/discovery; publishing is REST under that account's token. |
| Q-2 | Canon for an MR↔task-card link? | **Withdrawn**. The statement of intent is the MR title and description. |
| Q-3 | Code egress to the Cursor API? | **Allowed.** The architecture basis (local runtime + Grok 4.6 Fast) is confirmed. |
| Q-4 | Auto-fix or comments? | **Consultative comments** + an optional bot Approve as a signal to the team lead (not a gate); auto-fix is a potential Phase 4. |
| Q-5 | Service language? | **TypeScript** (`@cursor/sdk`); Python is an alternative. |
| Q-6 | Project enrollment? | Pilot — `explicit` on 1–3 repos; rollout — `membership` (bot account in the group). |
| Q-7 | Model? | **Cursor Grok 4.6 Fast** (`cursor-grok-4.6-high-fast`). |

Remaining operational clarifications (they do not block the start):

- The exact **bot-account role** in GitLab (Reporter vs Developer) — check on the
  instance whether the rights are enough for notes/discussions on MRs.
- The existing **branch-name format** — tune `branch_regex` to match it.

## 5. First steps (actionable)

1. **Create a GitLab bot account** (Mira) — a single principal for read/write/discovery;
   grant access to the pilot repositories and check the right to write notes on MRs.
2. Put the model key on the worker image and confirm that image can reach the model provider.
   Core does not hold the key.
3. ~~Lock in an MR↔task-card convention (Q-2).~~ Withdrawn.
4. Run Phase 0 (PoC) on 5–10 real MRs and assess quality and cost.
5. Based on the PoC — MVP (Phase 1); then phases 2+ according to this roadmap.

## 6. Future forks (later)

- Self-hosted model execution, if egress turns out to be unacceptable.
- A second VCS through adapters (the architecture is already ready).
- Policies that learn per team (accumulated accepted/dismissed → auto-tuning).
- Integration with the human review process (a summary on the MR, metrics for the team lead).

## Related materials

- Overview and boundaries — [overview.md](./overview.md)
- Requirements — [requirements.md](./requirements.md)
- Glossary — [domain-glossary.md](./domain-glossary.md)
- ADRs and architecture decisions — [../04-architecture/adr/README.md](../04-architecture/adr/README.md)
- Security — [../05-operations/security.md](../05-operations/security.md)
