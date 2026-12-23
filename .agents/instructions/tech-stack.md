# Tech stack

## Stack

- **TypeScript** strict, ESM, **Node ≥26**: runs `.ts` directly; `tsc` (NodeNext) builds `dist/`.
  Relative imports carry the `.ts` extension (`rewriteRelativeImportExtensions`).
- **Runtime deps:** `ajv` (findings schema), `yaml` (policy), `amqplib` (RabbitMQ), `es-toolkit`
  (no `/compat`; prefer it over a hand-rolled generic helper, [`conventions.md`](conventions.md) §4),
  `i18next`, `@modelcontextprotocol/sdk`; model SDKs `openai`, `@anthropic-ai/sdk`,
  `@cursor/sdk`, `@opencode/sdk`. Optional `pg`.
- **Dev:** `typescript` 6, `oxlint` + `oxlint-plugin-legibility`, `oxfmt`, `type-fest`
  (utility types, `import type` only, [`conventions.md`](conventions.md) §5), `@types/node`.
- **Storage:** Postgres is required for core roles (`MIRA_STORE=postgres`, used by the command ledger).
  A `node:sqlite` store adapter still exists, but `main.ts` refuses to start core without Postgres.
- **Queue:** RabbitMQ is the only queue. It carries the `ReviewJob` intake and the worker command bus.
- Domain algorithms (debounce, globs, diff partitioning, redaction, policy merge) are hand-written. Finding
  order uses `localeCompare` (`core/findings/order.ts`).

## Commands

```bash
npm run typecheck     # tsc --noEmit, src + tsconfig.test.json
npm run lint          # oxlint + type-aware prefer-boolean-shortcut (lint:fix to autofix)
npm run format        # oxfmt + scripts/format post-pass (ternaries, braceless if/else), skips *.md
npm run format:check  # the same formatting check without writing
npm test              # node --test: src/**/*.test.ts + scripts/**/*.test.mjs
npm run build         # tsc → dist/
npm run start:ts      # node src/entrypoints/main.ts (needs ROLE); npm start runs dist/
docker compose -f deploy/docker-compose.dev.yml up --build   # Postgres + RabbitMQ + core + worker
```

Run `typecheck` + `format:check` + `lint` + `test` before every commit. `test/integration/*` is not part of `npm test`.

## Environment

Full list: [`docs/03-reference/environment.md`](../../docs/03-reference/environment.md). Template: `.env.example`.
Config is validated at startup, so a bad value stops the process before it serves anything.

- **Core (required):** `ROLE` = `api` | `orchestrator` (`worker` and `poller` are rejected), `GITLAB_BASE_URL`,
  `GITLAB_TOKEN`, `MIRA_STORE=postgres` + `DATABASE_URL`, `RABBIT_URL`.
- **Core (common):** `MIRA_PUBLISHER` (`log` default | `gitlab`), `GITLAB_WEBHOOK_SECRET`, `MIRA_POLICY_CONFIG`,
  `MIRA_LOCALES_DIR`, `MIRA_ADMIN_TOKEN`, `MIRA_QUEUE_PREFIX` (default `mira`),
  `MIRA_WORKER_DEFAULT_ROUTE` / `_MODEL`, and auto-webhook `MIRA_AUTO_WEBHOOK` + `MIRA_PUBLIC_URL`.
  Core never reads `LLM_*`.
- **Worker:** `WORKER_ENGINE` (`openai` | `anthropic` | `cursor` | `opencode` | `cli`, required),
  `WORKER_LLM_API_KEY[_FILE]` (required except `cli`), `WORKER_LLM_BASE_URL` (required for openai),
  `WORKER_GIT_TOKEN[_FILE]`, `WORKER_CONCURRENCY`, `RABBIT_URL`, `MIRA_HARNESS_DIR`
  (default `harness`), `MIRA_CHECKOUT` (`fresh` | `mirror` + `MIRA_CHECKOUT_CACHE_DIR`),
  `MIRA_MCP_*` (secrets referenced by pack `mcp:` entries).
  The worker **rejects** `DATABASE_URL`, `GITLAB_TOKEN`, and `LLM_API_KEY`. Removed harness env names
  fail startup ([`environment.md`](../../docs/03-reference/environment.md)).
- **Secrets:** `PUT /admin/secrets` rotates only `GITLAB_TOKEN` without a restart. The model key lives on the
  worker as a file secret; rotating it requires a redeploy.

## Images and release

One `deploy/Dockerfile`, two targets on `node:26`:
- `core`: no git, model SDKs removed, keeps `pg`.
- `worker-api`: git and model SDKs, no `pg`.

CLI workers, one image per CLI, live in `deploy/cli-workers/` and build `FROM` `worker-api`:
`worker-cli-opencode`, `worker-cli-claude`, `worker-cli-cursor`, `worker-cli-codex`.

GitHub Actions CI runs on PRs and `main`: typecheck, format check, lint, test, and local builds of `core`, `worker-api`, and the four CLI images without pushing.
release-please tags `vX.Y.Z` and pushes those images to GHCR.
Releases happen only on request: [`docs/05-operations/release.md`](../../docs/05-operations/release.md).

## External services

- **GitLab** (self-hosted): reads go through `GitLabReader` / `GitLabCiReader`. Writes go over REST as the bot
  account: notes, discussions, advisory Approve, MR description. Auto-webhook needs Maintainer access on each
  project. API details: [`integrations-api.md`](../../docs/03-reference/integrations-api.md).
- **Model API:** only the worker calls it, through `WORKER_ENGINE`, and it sends MR code. Information security
  allows this ([`security.md`](../../docs/05-operations/security.md)).
- **MCP:** the worker calls MCP tools from the routed pack's `mcp:` list
  ([`harness.md`](../../docs/03-reference/harness.md#mcp-servers-mcp)). Cursor MCP servers and `.cursor/rules` in this
  repo are dev tooling, not the runtime.
