# Quick start

**Mira Review Bot** is an autonomous AI code-review service for Merge Requests in self-hosted GitLab: it reads the MR diff and required CI, and runs the review through the model API. More about the product — [Overview](../01-concepts/overview.md).

---

## Prerequisites

| Component | Version / note |
| --- | --- |
| **Node.js** | **≥ 26** (`engines` in `package.json`; `.ts` runs natively, without ts-node) |
| **git** | On the worker image, to check out a review. The core image has no git |
| **Access tokens** | GitLab token for core. The model key stays on the worker image |

---

## Clone and install

```bash
git clone https://github.com/KoninMikhail/mira-gitlab-review-assistant.git
cd mira-gitlab-review-assistant
npm install
```

---

## Environment setup

1. Copy the template:

```bash
cp .env.example .env
```

2. Fill in the **required** variables in `.env` (the file is loaded at startup; if any are missing, the service fails with `ConfigError`). The GitLab token can later be rotated without a restart: `PUT /admin/secrets` — [environment.md](../03-reference/environment.md).

| Variable | Purpose |
| --- | --- |
| `GITLAB_BASE_URL` | Base URL of self-hosted GitLab (for example `https://gitlab.example.com`) |
| `GITLAB_TOKEN` | Token for **reading** MRs and metadata |

Core does not read `LLM_*`. The worker image takes `WORKER_LLM_API_KEY` or `WORKER_LLM_API_KEY_FILE`. The full env table — [Environment variables reference](../03-reference/environment.md).

---

## Development commands

From `package.json`:

```bash
npm run typecheck   # tsc --noEmit (src + test)
npm run lint        # oxlint
npm test            # node --test
npm run build       # tsc → dist/
npm start           # node dist/entrypoints/main.js (after build)
npm run start:ts    # node src/entrypoints/main.ts (without a build; ROLE is required)
```

Recommended minimum before a commit: `typecheck` + `lint` + `test`.

`npm start` / `npm run start:ts` runs one core role. Set `ROLE` to `api` or `orchestrator`, and set `RABBIT_URL`. `ROLE=worker` and `ROLE=poller` are rejected.

---

## First run

Bring up RabbitMQ, then start the core roles (`api`, `orchestrator`) and the worker image. A webhook (hand-made or `MIRA_AUTO_WEBHOOK`) enqueues reviews; the orchestrator dispatches; the worker runs the model.

> On the current phase the publisher runs in **dry-run**: findings are written to the log and are **not** published to GitLab.

---

## Model worker

The model runs in the worker image through SDK adapters (`src/adapters/llm/`). There is no local agent binary to install. Layout — [worker-layer.md](../04-architecture/worker-layer.md).

---

## Where to look next

| Topic | Where |
| --- | --- |
| Terms, domain, how the product works | [Concepts](../01-concepts/README.md) · [Overview](../01-concepts/overview.md) |
| How-to: local development | [Guides](../02-guides/README.md) · [Run a review](../02-guides/run-review-poc.md) · [Local development](../02-guides/local-development.md) |
| Env, CLI, schemas, configs | [Reference](../03-reference/README.md) · [Environment variables](../03-reference/environment.md) · [CLI](../03-reference/cli.md) |
| Hexagonal, layers, data flow | [Architecture](../04-architecture/README.md) · [Architecture overview](../04-architecture/overview.md) |
| Deploy, operations, prod | [Operations](../05-operations/README.md) · [Deployment](../05-operations/deployment.md) |
| Rules for AI agents | [AGENTS.md](../../AGENTS.md) |
| Phases and roadmap | [roadmap](../01-concepts/roadmap.md) |
