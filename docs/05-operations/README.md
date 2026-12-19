# Operations

This section covers **production deployment**, security, observability, and access to the Mira Review Bot service. The target environment is a dedicated server with network access to self-hosted GitLab and the model API.

**Current phase:** one Docker image, core roles `api` and `orchestrator` and the worker image, a RabbitMQ queue, SQLite, the publisher in **dry-run** mode (findings in the log only). Publishing to the MR and Postgres as the shared store are **later phases**.

> **Blocker 🔑P2:** the GitLab service account `mira_review_bot` (id=30) has not been granted access to the pilot repositories — live runs and publishing are deferred.

---

## Contents

| Document | About |
| --- | --- |
| [deployment.md](./deployment.md) | Server topology, Docker image, `docker-compose`, `ROLE`, healthz, policy config, sizing |
| [release.md](./release.md) | GitHub release, GHCR image tags, running a published version |
| [security.md](./security.md) | Secrets, isolation, bot privileges, egress to the model API, prompt injection |
| [observability.md](./observability.md) | Structured logs, redaction, in-memory metrics, audit, alerts (plan) |
| [worker-cutover.md](./worker-cutover.md) | Shadow, parity report, switch to the worker, rollback, soak checks |

---

## Quick links

| Topic | Document |
| --- | --- |
| First local run | [00-onboarding](../00-onboarding/README.md) |
| Environment variables | [environment.md](../03-reference/environment.md) |
| Policy YAML | [policy-config.md](../03-reference/policy-config.md) |
| Process commands | [cli.md](../03-reference/cli.md) |
| Integrations (GitLab, model API) | [integrations-api.md](../03-reference/integrations-api.md) |
| Architecture and layers | [overview.md](../04-architecture/overview.md) |
| Roadmap | [roadmap.md](../01-concepts/roadmap.md) |

---

## Pre-production checklist (short)

1. Secrets only in ENV / a secret manager — not in VCS and not in repositories' `.mira/config.yml`.
2. The bot `mira_review_bot` is added to the pilot projects with the minimum role required.
3. `MIRA_POLICY_CONFIG` is mounted read-only; the bot has Maintainer on each project (auto-webhook) or each project has a hand-made webhook.
4. Egress is limited: GitLab and the model API.
5. Logs are collected centrally; secret and diff redaction has been checked.
6. `/healthz` is in monitoring; the `/data` volume (SQLite) is backed up.

Details — in [security.md](./security.md) and [deployment.md](./deployment.md).
