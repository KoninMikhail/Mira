# Project brief

**Mira** is a self-hosted AI code-review service for GitLab merge requests. It reviews the MR
diff (plus description and CI results) for bugs, regressions, security and performance issues,
and posts findings back to the MR. It also answers `@mira` in MR threads.
Overview: [`docs/01-concepts/overview.md`](../../docs/01-concepts/overview.md).

Flow: GitLab webhook → core decides (policy, CI wait, idempotency) → worker runs the model →
core publishes the review.

## Boundaries

- **Advisory, not a gate.** Never blocks merge or pushes fixes. Approve on `verdict: ok` is a hint.
- **Not CI.** Never runs tests or linters; reads CI results as context.
- **No GitLab CI pipeline for deploy.** Mira is a standalone service.
- **No task tracker.** Context is the MR diff, title, description, and CI. An external system can
  be attached only as an operator MCP server.

## Locked decisions

| Aspect | Decision |
| --- | --- |
| Language | TypeScript ESM on Node ≥26 (runs `.ts` natively) |
| Architecture | Hexagonal, modular monolith |
| Processes | Core image (`ROLE=api` / `orchestrator`) + separate stateless worker image |
| Model | `WORKER_ENGINE` selects openai, anthropic, cursor, opencode, or cli |
| Prompts | Harness lives in the worker; one generic CLI engine |
| Trigger | GitLab webhook (manual or auto by Maintainer membership) and ChatOps `@mira` |
| VCS | Self-hosted GitLab `gitlab.ai-referent.ru`, bot `mira_review_bot` (id 30) |
| Publishing | Dry-run log by default; `MIRA_PUBLISHER=gitlab` publishes live |

Live publishing is blocked until the bot gets write access to pilot projects ("P2" in
[`docs/05-operations/`](../../docs/05-operations/README.md)). Phases are in
[`roadmap.md`](../../docs/01-concepts/roadmap.md), and its phase text lags the code.
