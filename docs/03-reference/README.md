# 03 — Reference

Facts from the code: env, ports, domain, schemas, policy, CLI, external APIs. Minimal prose.

## Files in this section

| File | Contents |
| --- | --- |
| [environment.md](./environment.md) | Environment variables (required / optional) |
| [pilot-analytics.md](./pilot-analytics.md) | Pilot dashboard, trend windows, metric definitions, assessments and file exports |
| [ports.md](./ports.md) | `core` ports and implementations in `adapters` |
| [domain-types.md](./domain-types.md) | Domain types in `src/core/domain` |
| [worker-contract.md](./worker-contract.md) | Worker wire contract: commands, results, limits, errors |
| [finding-schema.md](./finding-schema.md) | Findings JSON contract (snake_case) and the mapping into the domain |
| [policy-config.md](./policy-config.md) | Policy YAML (`MIRA_POLICY_CONFIG`) |
| [harness.md](./harness.md) | Worker harness: packs per model, prompts, settings, engine params, MCP servers (`MIRA_HARNESS_DIR`) |
| [cli.md](./cli.md) | Entrypoints: `ROLE`, `main`, the model worker |
| [integrations-api.md](./integrations-api.md) | GitLab REST and the model API |

## Related sections

| Topic | Path |
| --- | --- |
| Product overview | [../01-concepts/overview.md](../01-concepts/overview.md) |
| Domain glossary | [../01-concepts/domain-glossary.md](../01-concepts/domain-glossary.md) |
| Policy setup | [../02-guides/configure-project-policy.md](../02-guides/configure-project-policy.md) |
| How a review starts | [../02-guides/run-review-poc.md](../02-guides/run-review-poc.md) |
| Architecture | [../04-architecture/overview.md](../04-architecture/overview.md) |
| Review pipeline | [../04-architecture/review-pipeline.md](../04-architecture/review-pipeline.md) |
| ADR | [../04-architecture/adr/README.md](../04-architecture/adr/README.md) |
| Security | [../05-operations/security.md](../05-operations/security.md) |
| Observability | [../05-operations/observability.md](../05-operations/observability.md) |

## Sources

| Area | Path in the repo |
| --- | --- |
| Env / policy loader | `src/config/` |
| Ports | `src/core/ports/index.ts` |
| Domain | `src/core/domain/index.ts` |
| Findings | `src/core/findings/`, `schema/findings.schema.json` |
| Policy | `src/core/policy/` |
| Composition root | `src/entrypoints/main.ts` |
| Adapters | `src/adapters/` |
| Harness | `harness/`, `src/worker/harness/`, `src/adapters/harness/fs/` |
