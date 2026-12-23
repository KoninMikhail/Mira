# Deployment

The target environment is a **dedicated server** with network access to `gitlab.ai-referent.ru` and the model API. Mira is not a job in a project's GitLab CI. Its own images are built and published by GitHub Actions — [release.md](./release.md).

**Implemented:** two images from one Dockerfile (`core` and `worker-api`), four optional CLI worker images under `deploy/cli-workers/`, core roles `api` / `orchestrator`, a webhook, a RabbitMQ queue, and publishers (log or GitLab). The model worker checks out and calls the model; core publishes.

**Planned:** Postgres as the shared state store, publishing to the MR.

> **Blocker 🔑P2:** the bot `mira_review_bot` (GitLab id=30) has no access to the pilot repositories — the service can be brought up.

---

## 1. Process topology

### 1.1. MVP (current implementation)

```mermaid
flowchart TB
    subgraph Server["Dedicated server"]
        API[mira-api]
        ORC[mira-orchestrator]
        WORK[mira-worker]
        Q[(RabbitMQ)]
        DB[(state store)]
        WS[/work<br/>worker checkout/]
    end
    GL[GitLab] -- webhook --> API
    API --> Q
    Q --> ORC
    ORC --> DB
    ORC --> WORK
    WORK --> WS
    WORK -- model API --> MODEL[model provider]
    ORC -- publish --> GL
```

Core image: `api`, `orchestrator`. Worker image: `worker-api`.

- **orchestrator** — presence, CI, review key, dispatch, publication, `record`;
- **worker** — checkout, model call, aggregate, normalize. It does not publish and it does not open the database;
- **api** — serves `GET /healthz` on port `HEALTH_PORT` (default `8080`).

The queue is **RabbitMQ** (`RABBIT_URL`). `MIRA_DB_PATH` (SQLite) is not used by any core role (every core role requires `MIRA_STORE=postgres`).

### 1.2. Prod compose

```mermaid
flowchart TB
    subgraph Server["Dedicated server"]
        RP[Reverse proxy / TLS]
        API[mira-api<br/>core image]
        ORC[orchestrator<br/>core image]
        Q[(RabbitMQ)]
        W1[worker #1<br/>worker image]
        W2[worker #2<br/>worker image]
        DB[(Postgres)]
        WS[/work/]
    end
    GL[GitLab] -- webhook --> RP --> API --> Q
    Q --> ORC
    ORC --> DB
    ORC --> W1 & W2
    W1 & W2 --> WS
    W1 & W2 --> MODEL[model provider]
    ORC -- publish --> GL
```

This is the shape of `deploy/docker-compose.prod.yml` (§4.2). It is not a claim that a live server has been cut over.

---

## 2. Docker images

File: `deploy/Dockerfile`. One multi-stage build, two targets, base `node:26-bookworm-slim`.

| Target | What runs | Ships | Does not ship |
| --- | --- | --- | --- |
| `core` | `api`, `orchestrator` | `ca-certificates`, `locales/`, `deploy/entrypoint.sh` | git, model SDKs, `schema/`, `harness/` |
| `worker` | the model worker, own `ENTRYPOINT` | `git`, `ca-certificates`, model SDKs, `harness/`, `schema/` | optional `pg` |

Published tags and how to run them — [release.md](./release.md).
CLI worker images — [deploy/cli-workers](../../deploy/cli-workers/README.md) and [ADR 003](../04-architecture/adr/003-worker-api-and-cli-images.md).
Upgrading to schema v2: [Upgrading from schema v1](../02-guides/customize-harness.md#upgrading-from-schema-v1).
Local compose keeps `mira-review-bot:core` and `mira-review-bot:worker-api` unless `MIRA_CORE_IMAGE` and `MIRA_WORKER_IMAGE` are both set.

The shared build stage runs `npm ci` and `npm run build`. Each runtime stage runs `npm ci --omit=dev` (the worker also `--omit=optional`, which drops `pg`). The core stage then deletes the model SDK packages.

| Image | Entrypoint | Defaults |
| --- | --- | --- |
| `core` | `deploy/entrypoint.sh` → `node dist/entrypoints/main.js` | `MIRA_DB_PATH=/data/mira.db`, `HEALTH_PORT=8080` |
| `worker` | `node dist/entrypoints/worker/main.js` | `WORKSPACE_ROOT=/work` |

Core does not mount a checkout. The worker image does.

---

## 3. Entrypoint and roles (`ROLE`)

Core image: `deploy/entrypoint.sh` starts `node dist/entrypoints/main.js`. **`ROLE`** is `api` or `orchestrator` (`src/entrypoints/role.ts`). `ROLE=worker` and `ROLE=poller` are rejected. `MIRA_PROCESS=worker` exits: the model worker is not a core role.

| `ROLE` | Behavior |
| --- | --- |
| `orchestrator` | Queue consume, presence / CI / review key, dispatch, publication |
| `api` | `/healthz` + `/admin/secrets` + webhook |

`ROLE` is required. A missing or unknown value → fatal at startup.

The worker image does not use `deploy/entrypoint.sh`. Its `ENTRYPOINT` is `node dist/entrypoints/worker/main.js`.

Core composition root at startup:

1. `loadConfig()` — GitLab settings from ENV. Core does not read `LLM_*`;
2. `loadPolicy()` — YAML from `MIRA_POLICY_CONFIG` (or built-in defaults);
3. adapter wiring: `GitLabReader`, the state store, `RabbitQueue`, publisher. The model call is not wired here.

---

## 4. Compose

`deploy/docker-compose.yml` was removed. Dev and prod are separate files.

### 4.1. Dev compose

File: `deploy/docker-compose.dev.yml`. Core services (`api`, `orchestrator`) build target `core`. The dev worker keeps `deploy/Dockerfile.dev`, `node --watch`, and a `src` bind mount. GitLab stays external. How to start it — [local-development.md](../02-guides/local-development.md).

### 4.2. Prod compose

File: `deploy/docker-compose.prod.yml`.

- `api` and `orchestrator` use image `${MIRA_CORE_IMAGE:-mira-review-bot:core}` and `env_file: deploy/.env`. They do not mount checkouts.
- `worker` uses image `${MIRA_WORKER_IMAGE:-mira-review-bot:worker-api}`, has no `env_file`, and reads URL and model names from `deploy/.env.worker`.
- Worker tokens are Compose file secrets: `worker_llm_api_key` (`WORKER_LLM_API_KEY_FILE`) and `worker_git_token` (`WORKER_GIT_TOKEN_FILE`). Core never receives those files.

### Custom harness

Mount a directory over `MIRA_HARNESS_DIR` to replace the image's `harness/`. The commented volume in `deploy/docker-compose.prod.yml` does this and leaves the default image harness in place until it is uncommented. See [customize-harness.md](../02-guides/customize-harness.md).

### CLI workers

`WORKER_ENGINE=cli` runs a command from the pack. Ready images, one CLI each, are in [deploy/cli-workers](../../deploy/cli-workers/README.md). The default OpenCode image uses a free DeepSeek model and does not need `WORKER_LLM_API_KEY`. Point `MIRA_WORKER_IMAGE` at a CLI image to run it; prod compose still defaults to `mira-review-bot:worker-api`. The Claude Code example is [examples/cli-claude-code](../../examples/cli-claude-code).

`--scale worker=N` still scales the worker image:

```bash
docker compose -f deploy/docker-compose.prod.yml up -d --scale worker=N
```

### Without Docker

**systemd** units can run the same processes: core roles via `node dist/entrypoints/main.js` with `ROLE=api|orchestrator`, and the model worker via `node dist/entrypoints/worker/main.js`.

---

## 5. Health check

| Parameter | Value |
| --- | --- |
| Path | `GET /healthz`; live keys — `PUT /admin/secrets` |
| Port | `HEALTH_PORT` (default `8080`) |
| Response | `200`, `{"status":"ok"}` |
| Other paths | `404` (except the webhook and `/admin/secrets`) |

**Current limitation:** healthz does not check GitLab, the model API, or the DB — only HTTP-server liveness. Extended readiness is a **future improvement**.

Docker Compose uses the built-in `healthcheck` (see above).

---

## 6. Configuration

Two levels: **secrets and runtime** (ENV) and **review policy** (YAML).

### 6.1. Environment variables

The full reference is [environment.md](../03-reference/environment.md).

**Required** (`loadConfig()` in `src/config/index.ts`):

| Variable | Purpose |
| --- | --- |
| `GITLAB_BASE_URL` | GitLab base URL (without `/api/v4`) |
| `GITLAB_TOKEN` | Access token (`PRIVATE-TOKEN`) |

The model key is not a core variable. SDK worker engines read `WORKER_LLM_API_KEY` or `WORKER_LLM_API_KEY_FILE`. `WORKER_ENGINE=cli` may start without that key when the pack omits `keyEnv`.

**Worker** (`src/config/worker.ts`; full list in [environment.md](../03-reference/environment.md)):

| Variable | Default | Purpose |
| --- | --- | --- |
| `WORKER_ENGINE` | — (required) | `openai`, `anthropic`, `cursor`, `opencode`, or `cli` |
| `MIRA_HARNESS_DIR` | `harness` | Harness directory. Set it when mounting a custom tree |
| `WORKER_LLM_BASE_URL` | — | Required for `openai` only; the worker reports a missing URL at startup |

**Operational** (read in `main.ts`):

| Variable | Default | Purpose |
| --- | --- | --- |
| `ROLE` | — | Core role: `api` or `orchestrator`. `worker` and `poller` are rejected |
| `MIRA_POLICY_CONFIG` | — | Path to the policy YAML |
| `MIRA_DB_PATH` | `mira.db` | SQLite state store; not used by any core role (every core role requires `MIRA_STORE=postgres`) |
| `WORKSPACE_ROOT` | temp | Git checkout root on the worker image only |
| `MAX_CONCURRENCY` | `1` | Parallel core intake tasks |
| `HEALTH_PORT` | `8080` | `/healthz` port |
| `MIRA_AUTO_WEBHOOK` | `false` | Enable auto-webhook reconcile in the `api` role |
| `MIRA_PUBLIC_URL` | — | Public base URL of `api` that GitLab calls. Required when auto-webhook is on |
| `MIRA_HOOK_RECONCILE_MS` | `300000` | Reconcile interval |

Secrets are **never** placed in the policy YAML — ENV only. See [security.md](./security.md).

### 6.2. Policy YAML

Example: `deploy/config.example.yml`. Mounted into the container as `/etc/mira/config.yml`.

```yaml
defaults:
  review_on: [open, ready, manual]   # push/reopen — webhook-only (phase 2)
  strictness: balanced
  ignored_globs:
    - '**/*.lock'
    - '**/package-lock.json'
    - '**/dist/**'
    - '**/*.min.js'
  decomposition:
    mode: single
  model: "cursor-grok-4.6-high-fast"

projects:
  group/sub/project-a:
    strictness: strict
```

Field details — [policy-config.md](../03-reference/policy-config.md).

**Enrollment (connecting repositories):** a project connects when Mira is Maintainer and `MIRA_AUTO_WEBHOOK` is on, or when the project has a hand-made webhook.

A per-repo override (`.mira/config.yml` in the repository) is a **plan**; global information-security parameters are not overridden from the repo.

---

## 7. Network requirements

| Direction | From | To | Why | Phase |
| --- | --- | --- | --- | --- |
| Egress | mira | GitLab | read MR, diff, clone | **0–1** |
| Egress | mira | model API | model inference | **0–1** |
| Ingress | GitLab | mira:8080 (via a TLS proxy) | webhooks | **phase 2** |
| Egress write | mira | GitLab | publishing to the MR | **phase 2** |

Egress to the Cursor API is allowed by the information-security policy. See [security.md](./security.md).

**Auto-webhook.** The bot needs the Maintainer role on a project, and `MIRA_PUBLIC_URL` must be reachable from GitLab.

---

## 8. Server capacity estimate

### 8.1. Principle

Model inference runs **on the Cursor API side**, not on our server. No GPU is needed. The bottlenecks are the number of parallel reviews (CPU/RAM) and Cursor API quotas.

### 8.2. Budget per review slot

| Resource | Per 1 slot | Comment |
| --- | --- | --- |
| vCPU | ~0.5 effective, reserve 1.0 | Bursts; while idle it waits on the network |
| RAM | ~2 GB | Node + git + MCP |
| Disk `/work` | ~2–3 GB | Ephemeral checkout, GC after the task |
| Duration | ~3–8 min | Mostly waiting on the model |

### 8.3. Background (MVP, SQLite)

| Component | vCPU | RAM |
| --- | --- | --- |
| OS + Docker | 0.5 | 0.5–1 GB |
| mira (`api` + `orchestrator` + `worker`) | 0.25–0.5 | 0.5–1 GB |
| SQLite | negligible | negligible |
| **Background total** | **~1 vCPU** | **~2 GB** |

With RabbitMQ + Postgres, add ~1 vCPU / ~1–2 GB.

### 8.4. Recommended tiers

| Tier | MR/day | Parallelism | vCPU | RAM | Disk | Topology |
| --- | --- | --- | --- | --- | --- | --- |
| **S — pilot** | up to ~30 | 1–2 | **2–4** | **4–8 GB** | 60 GB | 1 container `all` |
| **M — team** | ~100–150 | 4–6 | **8** | **16 GB** | 150 GB | api + 2–3 workers |
| **L — several teams** | ~400+ | 12–16 | **16–24** | **48–64 GB** | 400 GB | horizontal workers |

Limit load through `MAX_CONCURRENCY` — a queue is better than an OOM.

> The main "cost" is the Cursor subscription/tokens, not the server hardware.

---

## 9. Operations

| Task | MVP | Future |
| --- | --- | --- |
| Health | `/healthz` + Docker healthcheck | readiness of dependencies |
| Logs | stdout JSON → centralized collection | see [observability.md](./observability.md) |
| Backup | volume `mira-data` (SQLite) | Postgres dump |
| Image update | local build, or a published pair from [release.md](./release.md) | rolling update of workers |
| Workspace GC | cleanup after every job | TTL collector for `/work` |
| Rate limiting | via `MAX_CONCURRENCY`, `MIRA_HOOK_RECONCILE_MS` | per-project limits |

### Graceful shutdown

On `SIGINT` / `SIGTERM`: abort the api server, reconcile loop, and orchestrator loops, close the queue, `store.close()`, log `shutdown.complete`.

### Minimal MVP install (checklist)

1. Build the image from `deploy/Dockerfile`.
2. Fill in the ENV secrets (see `.env.example`).
3. Copy `config.yml` for project policy overrides (`defaults` and `projects`).
4. **Grant the bot access** to those projects in GitLab (🔑P2).
5. `docker compose up -d`; check `curl localhost:8080/healthz`.
6. Watch the logs: `webhook.listening` (and `hooks.reconcile` with auto-webhook), then `review.*` when an MR event arrives.

---

## See also

- [release.md](./release.md) — version, GHCR tags, running a published image
- [security.md](./security.md) — secrets, egress, isolation
- [observability.md](./observability.md) — logs and metrics
- [environment.md](../03-reference/environment.md) — ENV reference
- [roadmap.md](../01-concepts/roadmap.md) — webhook, publish, and Postgres phases
