# Environment variables

Sources: `src/config/index.ts`, `src/entrypoints/main.ts`, `src/config/worker.ts`, `.env.example`, `deploy/docker-compose.prod.yml`, `deploy/docker-compose.dev.yml`. The single-file `deploy/docker-compose.yml` was removed.

Required variables are loaded by `loadConfig()` at startup; the first missing one → `ConfigError`. Before that, `main` / the CLI read the file `MIRA_ENV_FILE` (default `.env`) into empty `process.env` keys, without overwriting ENV that is already set.

The GitLab token can be changed on a live process via `PUT /admin/secrets` (see below) — no restart is needed.

## Required

| Variable | Purpose | Example |
| --- | --- | --- |
| `GITLAB_BASE_URL` | GitLab base URL **without** `/api/v4` | `https://gitlab.example.com` |
| `GITLAB_TOKEN` | Access token (`PRIVATE-TOKEN`) | — |

Core roles do not read `LLM_*`. The worker reads `WORKER_*` (see Worker below).

## Optional

| Variable | Purpose | Default | Where it is read |
| --- | --- | --- | --- |
| `ROLE` | Core process role | required: `api` or `orchestrator` (`worker` and `poller` are rejected) | `main.ts` → `parseRole()` |
| `MIRA_POLICY_CONFIG` | Path to the policy YAML | unset → built-in defaults | `main.ts` → `loadPolicy()` |
| `MIRA_DB_PATH` | SQLite state store; not used by any core role (every core role requires `MIRA_STORE=postgres`) | `mira.db` | `main.ts` |
| `WORKSPACE_ROOT` | Root for MR git checkouts | unset → checkout in temp | worker only (`src/config/worker.ts`); core ignores it |
| `MAX_CONCURRENCY` | Parallel worker jobs | `1` (invalid / ≤0 → `1`) | `main.ts` → `concurrency()` |
| `HEALTH_PORT` | HTTP port for `/healthz` and `/admin/secrets` | `8080` (invalid / ≤0 → `8080`) | `main.ts` → `healthPort()` |
| `MIRA_ADMIN_TOKEN` | Bearer / `X-Mira-Admin-Token` for `/admin/secrets` | empty → loopback only | `main.ts` → `runApiServer` |
| `MIRA_ANALYTICS_PROJECTS` | Comma-separated exact GitLab project paths for [pilot analytics](./pilot-analytics.md) | empty → off | both core roles |
| `MIRA_ANALYTICS_TOKEN` | Read-only aggregate export key; requires project list and signed-by-secret webhooks | unset → off | both core roles |
| `MIRA_ANALYTICS_PEOPLE_TOKEN` | Optional separate read key including individual MR updates | unset → no named export | both core roles |
| `MIRA_ENV_FILE` | dotenv file: startup + persist after PUT | `.env` (empty string = off) | `main.ts` → `envFilePath()` |
| `GITLAB_WEBHOOK_SECRET` | Shared secret checked against the `X-Gitlab-Token` header. Required when `MIRA_AUTO_WEBHOOK` is on. | empty | `src/config/index.ts` → `loadConfig()` |
| `MIRA_AUTO_WEBHOOK` | Enable auto-webhook reconcile in the `api` role. `true`/`1`/`on` enable; `false`/`0`/`off`/empty disable; other values fail startup | off | `main.ts` → `readAutoWebhookSettings()` |
| `MIRA_PUBLIC_URL` | Public base URL of the `api` service that GitLab calls. Required when auto-webhook is on; the hook URL is this value plus `/webhook` | — | `main.ts` → `readAutoWebhookSettings()` |
| `MIRA_HOOK_RECONCILE_MS` | Reconcile interval | `300000` | `main.ts` → `readAutoWebhookSettings()` |

## `ROLE`

| Value | Behavior |
| --- | --- |
| `api` | `/healthz`, `/admin/secrets`, and the webhook. Dispatches note commands. |
| `orchestrator` | Consumes the review queue. After presence, CI, and the review key, dispatches a `review` command, then publishes the worker's `ReviewResult`. |

`ROLE` is required on the core image. `ROLE=worker` and `ROLE=poller` are rejected. The model worker runs from the worker image, not from `ROLE`. A missing or unknown value → fatal: `Unknown ROLE: … (expected api|orchestrator)`.

`MIRA_PROCESS=worker` is not valid in the core image (the entrypoint exits). The worker image starts `dist/entrypoints/worker/main.js` from its own entrypoint.

## Worker execution (core)

`MIRA_EXECUTION` — removed in core Phase 1. Unset it; `worker` is accepted with a warning, any other value fails at startup. `MIRA_EXECUTION_PROJECTS` fails at startup when set.

| Env var | Default | Meaning |
| --- | --- | --- |
| `MIRA_WORKER_DEFAULT_ROUTE` | `default` | route when the route catalog does not pin one |
| `MIRA_WORKER_DEFAULT_MODEL` | — | model when the policy has no `model`; required at dispatch when the route catalog does not pin one |
| `MIRA_WORKER_SWEEP_MS` | `5000` | sweeper interval |
| `MIRA_WORKER_GRACE_MS` | `30000` | added to `deadlineAt` before a command counts as lost |

## Worker process

Read by `loadWorkerConfig()` in the worker image. These variables are the worker image's env, not the core image's. They are not in `.env.example`: the worker never reads that file. Compose passes the LLM key and the git token as files (`WORKER_LLM_API_KEY_FILE`, `WORKER_GIT_TOKEN_FILE`); core never holds the LLM key. A non-empty `DATABASE_URL`, `POSTGRES_URL`, `GITLAB_TOKEN`, or `LLM_API_KEY` is fatal: `worker must not receive <NAME>`.

| Env var | Required | Default | Rule |
| --- | --- | --- | --- |
| `RABBIT_URL` | yes | — | non-empty |
| `MIRA_QUEUE_PREFIX` | no | `mira` | `/^[a-z][a-z0-9_.-]*$/` |
| `WORKER_ROUTE` | yes | — | route name pattern |
| `WORKER_ID` | no | `${hostname}-${pid}` | non-empty |
| `WORKER_CONCURRENCY` | no | `1` | integer 1..16 |
| `WORKSPACE_ROOT` | no | temp `mira-worker` | — |
| `MIRA_CHECKOUT` | no | `fresh` | `fresh` or `mirror` |
| `MIRA_CHECKOUT_CACHE_DIR` | when `mirror` | — | — |
| `WORKER_GIT_USERNAME` | no | `oauth2` | non-empty |
| `WORKER_GIT_TOKEN` or `WORKER_GIT_TOKEN_FILE` | one of them | — | presence only |
| `WORKER_ENGINE` | yes | — | `openai` / `anthropic` / `cursor` / `opencode` / `cli` |
| `WORKER_LLM_BASE_URL` | when `openai` | anthropic has a built-in default; cursor, opencode, and cli do not use it | `http(s)://` URL. For `anthropic`: optional; default `https://api.anthropic.com`. Give the host root without `/v1` (the SDK appends `/v1/messages`). `ANTHROPIC_BASE_URL` and `ANTHROPIC_API_KEY` are ignored by the worker. |
| `WORKER_LLM_API_KEY` or `WORKER_LLM_API_KEY_FILE` | one of them, except `WORKER_ENGINE=cli` | — | presence only. `cli` may start without a key; a pack that sets `keyEnv` still needs the key at run time |
| `WORKER_OPENCODE_PROVIDER` | when `opencode` | — | non-empty |
| `WORKER_MODELS` | no | empty (any) | comma list, trimmed, empty items dropped |
| `MIRA_HARNESS_DIR` | no | `harness` | Harness directory; default `harness` in the working directory. See [harness.md](./harness.md) |
| `MIRA_MCP_<NAME>` or `MIRA_MCP_<NAME>_FILE` | no | unset | Secrets referenced from a pack's `mcp:` entries. Unset unless a pack references them. See [harness.md](./harness.md#mcp-servers-mcp) |
| `WORKER_HEALTH_PORT` | no | unset (no server) | integer 1..65535 |

### Removed

A non-empty value (after trim) stops the worker with `WorkerConfigError`. A blank or whitespace-only value is treated as unset. Core does not read `MIRA_PROFILES_DIR`; the variable is ignored there.

| Name | Process | Startup error |
| --- | --- | --- |
| `WORKER_PROVIDER` | worker | `WORKER_PROVIDER was renamed to WORKER_ENGINE` |
| `WORKER_OPENAI_PROFILE` | worker | `WORKER_OPENAI_PROFILE was removed; set request params in a harness pack (docs/03-reference/harness.md)` |
| `WORKER_PROMPTS_DIR` | worker | `WORKER_PROMPTS_DIR was removed; mount a harness and set MIRA_HARNESS_DIR (docs/03-reference/harness.md)` |
| `MIRA_PROFILES_DIR` | worker | `MIRA_PROFILES_DIR was removed from the worker; put stack advice into a harness pack prompt (docs/03-reference/harness.md)` |
| `MIRA_PROFILES_DIR` | core | ignored |

## Composition-root constants (not env)

| Name | Value | Purpose |
| --- | --- | --- |
| `REVIEW_KEY_VERSION` | `review.v5` | Review key version (`ReviewKey.promptVersion`). A settled CI outcome other than wait is appended as `+ci.<kind>` |
| `PARTITION_VERSION` | `single.v1` | Decomposition version for idempotency |

## HTTP endpoints

| Path | Response |
| --- | --- |
| `GET /healthz` | `200`, `{"status":"ok"}` |
| `GET /admin/secrets` | `200`, `{"GITLAB_TOKEN":"set"|"missing"}` — without values |
| `PUT /admin/secrets` | JSON with `GITLAB_TOKEN`; `200` `{"updated":[...]}` |
| `POST /admin/secrets/reload` | Re-read `MIRA_ENV_FILE`; `200` `{"updated":[...]}` |
| other | `404` |

`/admin/secrets` is served on the `api` role. Auth: `Authorization: Bearer <MIRA_ADMIN_TOKEN>` or the header `X-Mira-Admin-Token`. If the token is empty — only requests from `127.0.0.1` / `::1` (local DX). `401` without key values.

Example (the process listens on `HEALTH_PORT`, default 8080):

```bash
curl -sS -X PUT http://127.0.0.1:8080/admin/secrets \
  -H "content-type: application/json" \
  -d "{\"GITLAB_TOKEN\":\"gl-live\"}"
```

`GITLAB_TOKEN` is one non-empty string. `LLM_API_KEY` is rejected with 400 since core Phase 1.

## Example `.env`

See `.env.example` at the repo root.

## See also

- [policy-config.md](./policy-config.md) — contents of `MIRA_POLICY_CONFIG`
- [harness.md](./harness.md) — worker harness directory (`MIRA_HARNESS_DIR`)
- [cli.md](./cli.md) — CLI `poc` (the same required env via `loadConfig()`)
- [../05-operations/security.md](../05-operations/security.md)
