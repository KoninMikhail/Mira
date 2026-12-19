# Local development

How to iterate on Mira Review Bot code: quality checks, tests without external systems, running entrypoints, and placing new code in the hexagonal architecture.

Quick start (clone, env) — [00-onboarding](../00-onboarding/README.md).

---

## Commands from `package.json`

| Command | What it does |
| --- | --- |
| `npm run typecheck` | `tsc --noEmit` for `src/` (excluding `*.test.ts`) + `tsconfig.test.json` |
| `npm run lint` | Oxlint (ignores `dist/` and `node_modules/`) |
| `npm run lint:fix` | Oxlint with autofix |
| `npm run format` | oxfmt plus the project line-break pass: multiline ternaries and braceless `if`/`else` bodies on the next line (excludes `*.md`) |
| `npm run format:check` | the same formatting check without writing |
| `npm test` | Co-located unit tests and lint rule regression tests |
| `npm run build` | `tsc` → `dist/` |
| `npm start` | `node dist/entrypoints/main.js` (after `build`) |
| `npm run start:ts` | `node src/entrypoints/main.ts` — the service without a build. `ROLE` is required |

**Recommended minimum before a commit:**

```bash
npm run typecheck && npm run format:check && npm run lint && npm test
```

(Aligned with `.agents/instructions/tech-stack.md` and onboarding.)

Use `npm run lint:fix -- src/path/to/file.ts` to limit the linter to a file
or directory. Oxlint suggests naming an `if` condition with two or more calls,
including chained methods, or a direct `existsSync` check. The command does
not apply Oxlint's dangerous fixes.

`npm run lint` also runs the type-aware `prefer-boolean-shortcut` rule. When
the TypeScript checker proves that every defined value of a variable is truthy,
it requires `!!value` instead of `value !== undefined` (or bare `value` in a
boolean position) and `!value` instead of `value === undefined`. Strings,
numbers, booleans, `null`, `unknown`, and unconstrained generics keep the
explicit comparison because truthiness would change behavior.

---

## Running processes locally

### Service roles

Start one process per role. `ROLE` is required: `api` or `orchestrator`.

```bash
# .env with LLM_API_KEY, LLM_MODEL, GITLAB_*, RABBIT_URL
# optional: MIRA_POLICY_CONFIG, MIRA_DB_PATH, WORKSPACE_ROOT, …
ROLE=api npm run start:ts
ROLE=orchestrator npm run start:ts
```

- `ROLE` — `api` \| `orchestrator` (`src/entrypoints/main.ts`). `ROLE=worker` and `ROLE=poller` are rejected.
- The publisher is currently `LogPublisher` — findings only in the structured log (dry-run).

After `npm run build`:

```bash
npm start
```

Healthcheck: `http://localhost:8080/healthz` (port — `HEALTH_PORT`, default 8080).

### Full pipeline (Docker Compose)

`deploy/docker-compose.dev.yml` starts the split pipeline on the laptop: Postgres, RabbitMQ, and the roles `api`, `orchestrator`, and the worker. Core services build `deploy/Dockerfile` target `core`. The worker builds `deploy/Dockerfile.dev` (Node 26 and git) and does not install Cursor. Compose passes `LLM_BASE_URL` and `LLM_API_KEY` from `.env` as `WORKER_LLM_BASE_URL` and `WORKER_LLM_API_KEY`. GitLab stays the external instance from `.env`.

The `api` and `orchestrator` services bind-mount `src/`, `locales/`, and `schema/`, and start through the core image entrypoint (`deploy/entrypoint.sh`, which runs `node dist/entrypoints/main.js`). The worker bind-mounts `src/`, `harness/`, and `schema/`, and runs `node --watch src/entrypoints/worker/main.ts`.

```bash
cp .env.example .env
# fill LLM_API_KEY, LLM_MODEL, LLM_BASE_URL, GITLAB_BASE_URL, GITLAB_TOKEN

docker compose -f deploy/docker-compose.dev.yml up --build
```

The policy file defaults to `deploy/config.example.yml`. Copy it and select that file. Create a webhook in a test project pointing at `http://<host>:8080/webhook` with `GITLAB_WEBHOOK_SECRET`, or set `MIRA_AUTO_WEBHOOK=true` and `MIRA_PUBLIC_URL`:

```bash
cp deploy/config.example.yml deploy/config.yml

MIRA_POLICY_FILE=./config.yml docker compose -f deploy/docker-compose.dev.yml up --build
```

`MIRA_POLICY_FILE` is relative to `deploy/`. These compose settings override the same keys in `.env`, so a local `.env` that still says `sqlite` does not change this stack:

| Key | Dev compose value |
| --- | --- |
| `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL` | not overridden; `.env` wins |
| `MIRA_QUEUE` / `RABBIT_URL` | `rabbit` on the compose network |
| `MIRA_STORE` / `DATABASE_URL` | `postgres` on the compose network |
| `MIRA_ENV_FILE` | empty (Docker injects `.env`; the container does not rewrite it) |
| `MIRA_PUBLISHER` | not overridden; `.env` wins (`log` by default) |

Published ports: API `8080`, Postgres `5432`, RabbitMQ `5672`, management UI `15672` (user and password `mira`). Host ports can be moved with `HEALTH_PORT`, `POSTGRES_PORT`, `RABBIT_PORT`, and `RABBIT_UI_PORT`.

`GET http://127.0.0.1:8080/healthz` is the liveness check. After `package-lock.json` changes, rebuild the image. On Docker Desktop, a save on a Windows drive sometimes does not wake `node --watch`; restart `api`, `orchestrator`, and `worker` in that case.

`npm run start:ts` loads `.env` from cwd (no need to export variables by hand). Rotate the GitLab token without a restart:

```bash
curl -sS -X PUT http://127.0.0.1:8080/admin/secrets \
  -H "content-type: application/json" \
  -d "{\"GITLAB_TOKEN\":\"gl-live\"}"
```

`LLM_API_KEY` on that endpoint is rejected. The model key stays on the worker. Details — [environment.md](../03-reference/environment.md).

---

## Tests and `src/core/ports/fakes/`

Tests use the **Node.js native test runner** (`node --test`), files **`src/<module>/*.test.ts`** next to the implementation; the test type config is `tsconfig.test.json`.

The folder `src/core/ports/fakes/` holds in-memory implementations of **all ports** from `src/core/ports/index.ts` for core unit tests **without network, git, or a real engine** (one class per file, re-exported by its `index.ts`):

| Class | Port | Purpose |
| --- | --- | --- |
| `FakeVcsReader` | `VcsReader` | Seed MR contexts; rejects unknown `(project, mr)` |
| `FakeVcsWriter` | `VcsWriter` | Records notes/discussions for publisher tests |
| `FakeIgnoreStore` | `IgnoreStore` | Mute finding fingerprints |
| `FakeReviewEngine` | `ReviewEngine` | A fixed `ReviewResult`; records the contexts it received |
| `InMemoryQueue` | `Queue` | FIFO + dedup by `JobKey` |
| `InMemoryStateStore` | `StateStore` | Idempotency by `ReviewKey` |
| `FakeClock` | `Clock` | Deterministic time |

Pattern: test `core/orchestrator`, `poc` (via injected deps) with fakes instead of the GitLab and model adapters.

Example of running one file:

```bash
node --test src/core/orchestrator/pipeline.test.ts
```

---

## Where to add new code (hexagon)

Dependencies point **inward, toward `core`**:

```text
entrypoints ──> core (domain, ports, orchestrator, …)
adapters ─────> core (implement ports)
```

| What you are adding | Where |
| --- | --- |
| A domain type, a finding structure | `src/core/domain/` |
| A new external contract | `src/core/ports/index.ts` |
| Review logic (partition, normalize, policy) | `src/core/<module>/` |
| Integration with GitLab / the model API / SQLite | `src/adapters/<system>/` |
| Wiring core + adapters, HTTP, CLI | `src/entrypoints/` — the **only composition root** for the service (`main.ts`) |
| Review prompt | a pack under `harness/` (`prompts/review.md` and the system files). Restart the worker after an edit |
| Findings JSON schema | `schema/findings.schema.json` |
| Unit test | `src/<module>/*.test.ts` next to the code; fakes — `src/core/ports/fakes/index.ts` |

Do **not** pull GitLab or the model API from `core/*`. Do **not** smear wiring across adapters.

Architecture summary — [overview.md](../04-architecture/overview.md), repo map — `.agents/instructions/codebase-map.md`.

---

## Stack and constraints

- **TypeScript ESM**, Node **≥ 24** — `.ts` runs natively (`"type": "module"`).
- Imports are **relative with a `.ts` extension** (`import … from './foo.ts'`).

---

## Typical dev loop

1. A branch + `.env` from `.env.example`.
2. Changes in `src/` (including co-located `*.test.ts`).
3. `npm run typecheck && npm run lint && npm test`.
4. For a functional check:
   - the service — `ROLE=api` (or `orchestrator`) and `RABBIT_URL`, then `npm run start:ts`.
5. Before push — typecheck + lint + test again.

---

## Next

- How a review starts — [run-review-poc.md](./run-review-poc.md)
- Policy YAML — [configure-project-policy.md](./configure-project-policy.md)
- Env and optional variables — [environment.md](../03-reference/environment.md)
- Deploy — [deployment.md](../05-operations/deployment.md)
