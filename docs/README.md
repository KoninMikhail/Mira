# Mira Review Bot — documentation

**Mira** is an autonomous AI code-review service for Merge Requests in self-hosted GitLab.
It runs on a dedicated server and reviews the MR diff against the author's
statement of intent (title and description), looking for bugs, regressions,
security/performance issues, and mismatches with that intent.

> The documentation was reorganized to the repository standard (`.cursor/rules/docs-structure.mdc`):
> sections are numbered directories `NN-kebab-case/`; folder order is the reading order.
> A compressed snapshot for AI agents is [`../.agents/README.md`](../.agents/README.md); task status lives in the MR or chat, phases in [01-concepts/roadmap](./01-concepts/roadmap.md).

## Sections

| # | Section | About | Entry point |
| --- | --- | --- | --- |
| 00 | [Onboarding](./00-onboarding/README.md) | Quick start: prerequisites, env, first run, commands | [README](./00-onboarding/README.md) |
| 01 | [Concepts](./01-concepts/README.md) | Product overview, requirements, domain glossary, roadmap | [overview](./01-concepts/overview.md) |
| 02 | [Guides](./02-guides/README.md) | How-to: run a review, policy setup, local development | [run-review-poc](./02-guides/run-review-poc.md) |
| 03 | [Reference](./03-reference/README.md) | Facts: env, ports, domain, finding schema, policy, harness, CLI, API | [environment](./03-reference/environment.md) |
| 04 | [Architecture](./04-architecture/README.md) | Hexagon, review pipeline, triggers, decomposition, **ADR** | [overview](./04-architecture/overview.md) · [adr](./04-architecture/adr/README.md) |
| 05 | [Operations](./05-operations/README.md) | Deployment, release, security, observability | [deployment](./05-operations/deployment.md) |

## How to read

- If you are new, start with [00-onboarding](./00-onboarding/README.md), then
  [01-concepts/overview](./01-concepts/overview.md).
- For facts (env, types, schemas, flags) — [03-reference](./03-reference/README.md).
- "Why it is built this way" — [04-architecture](./04-architecture/README.md) and
  the decision records in [04-architecture/adr](./04-architecture/adr/README.md).
- Operations — [05-operations](./05-operations/README.md).

## Architecture TL;DR

```mermaid
flowchart LR
    GL[GitLab self-hosted] -- webhook --> API[api]
    API --> Q[(Job queue)]
    Q --> W[Worker / Orchestrator]
    W --> CTX[Context Builder]
    CTX -- diff, files --> GLR[GitLab Reader]
    W --> ENG[Review Engine]
    ENG --> FIND[Structured findings]
    FIND --> NORM[Aggregate → Normalize]
    NORM --> PUB[Publisher dry-run: log]
    W --> ST[(SQLite state store)]
```

Phases **0 (PoC)** and **1 (MVP: polling + CLI engine + dry-run publisher)** are implemented.
The publisher currently only logs and **does not write** to GitLab. Phase details —
[01-concepts/roadmap](./01-concepts/roadmap.md).

## Related materials

- [`../.agents/README.md`](../.agents/README.md) — memory bank (compressed snapshot for AI agents).
- [`../AGENTS.md`](../AGENTS.md) — entry point for AI agents in the repository.
