# Guides for developers

Step-by-step instructions and runbooks: **how to do X** in the Mira Review Bot repository. For facts (env, CLI flags, YAML fields) — [Reference](../03-reference/README.md); for "what this is and why" — [Concepts](../01-concepts/README.md) and [Architecture](../04-architecture/README.md).

If you have just joined the project, start with the [Quick start](../00-onboarding/README.md).

---

## Contents

| Guide | When to read |
| --- | --- |
| [Run a review](./run-review-poc.md) | How a review starts: webhook or `@mira review` |
| [Configure project policy](./configure-project-policy.md) | Which repositories to review, strictness, glob ignores, `review_on` triggers |
| [Customize the harness](./customize-harness.md) | Change prompts, budgets, and request params per model; run a CLI worker; upgrade from schema v1 |
| [Local development](./local-development.md) | Dev loop: checks, tests with fakes, `start:ts`, Docker Compose, where code sits in the hexagon |
| [Performance and scaling](./performance-scaling.md) | Optional RabbitMQ queue, Postgres store, checkout cache — when a single process is the limit |

---

## Related materials

| Topic | Document |
| --- | --- |
| Environment variables | [environment.md](../03-reference/environment.md) |
| CLI (commands and flags) | [cli.md](../03-reference/cli.md) |
| Policy (YAML, fields) | [policy-config.md](../03-reference/policy-config.md) |
| Finding schema | [finding-schema.md](../03-reference/finding-schema.md) |
| Review pipeline | [review-pipeline.md](../04-architecture/review-pipeline.md) |
| Deployment | [deployment.md](../05-operations/deployment.md) |
