# Security

Mira has access to source code and (in later phases) the right to write to an MR — this is a sensitive perimeter. This document describes the threat model, secret handling, isolation, and measures against prompt injection.

**Current phase (0–1):** GitLab is **read** only; the publisher is **dry-run** (no writes to the MR). Mira does not call a task tracker.

---

## 1. Assets and threats

| Asset | Threat | Measure |
| --- | --- | --- |
| Source code | Leak to external services | Egress control; sending to the Cursor API is **allowed** by the information-security policy; the cloud engine in a private perimeter is off by default |
| Tokens (GitLab / model API) | Theft / leak | ENV / secret manager only; not in VCS; rotation; minimal scope |
| Right to write to an MR | Spam, harmful comments | **Phase 2:** Publisher only, under the bot account; the agent has no write tools |
| Webhook endpoint | Forged events, DoS | **Phase 2:** secret token, IP allowlist, rate limit |
| Agent execution | Influence from untrusted code in the MR | Ephemeral workspace; write-layer secrets are not in the agent env |
| Prompt injection | Manipulation of the review output | A strict role; a deterministic Publisher; findings schema validation |

---

## 2. Secrets

### 2.1. Storage and loading

Secrets are loaded from environment variables through `loadConfig()` (`src/config/index.ts`). Before validation, the process reads `MIRA_ENV_FILE` (default `.env`) into **empty** keys — ENV already set (Docker, systemd) is not overwritten.

| Variable | Purpose |
| --- | --- |
| `GITLAB_TOKEN` | GitLab API (`PRIVATE-TOKEN`), core image |
| `WORKER_LLM_API_KEY_FILE` | Model API key file, worker image only |

If any required variable is missing after the file is loaded → `ConfigError` and an immediate exit.

Rotation without a restart: `PUT /admin/secrets`. Values are not returned in responses or logs; GET shows only `set` / `missing`. If `MIRA_ADMIN_TOKEN` is empty, the endpoint accepts **loopback only**. With a published port (Docker `HEALTH_PUBLISH`), set `MIRA_ADMIN_TOKEN`.

**Forbidden:**

- storing secrets in git, images, `deploy/config.yml`, or a repository's `.mira/config.yml`;
- logging token values (see redaction below).

**Recommended:**

- a secret manager (Vault, Docker secrets) or a `.env` with mode `600` on the host;
- planned key rotation;
- passing the model key to the worker as a file (`WORKER_LLM_API_KEY_FILE`), not as a core environment variable.

Policy YAML (`MIRA_POLICY_CONFIG`) contains **only** review policy — it comes from a trusted admin config on the server, not from repositories under review.

### 2.2. Masking in logs

The module `src/observability/redact.ts` is applied to **every** JSON log line (`createLogger`):

- fields named `*token*`, `*apikey*`, `authorization` → `***`;
- OAuth2 URLs `oauth2:…@` → credentials are masked;
- strings of length ≥32 that look like secrets → `***`;
- fields `diff`, `prompt` → `<diff N bytes>` / `<prompt N bytes>` (no contents).

Details — [observability.md](./observability.md).

---

## 3. Accounts and least privilege

### 3.1. GitLab — the Mira bot account

| Parameter | Value |
| --- | --- |
| Username | `mira_review_bot` |
| GitLab user id | **30** |
| Purpose | A single service account: enrollment by membership, read MR, **write to the MR (phase 2)** |

**Current blocker 🔑P2:** the bot has not been granted access to the pilot repositories — live runs are impossible.

| Scope | Phase 0–1 | Phase 2+ |
| --- | --- | --- |
| Membership in projects/groups | required for read | the same |
| Read repository | yes | yes |
| Read / write MR notes & discussions | read only | write through the Publisher |
| Approve / unapprove MR (bot) | no | an advisory signal when `verdict: ok` (not a required rule) |

Do not use developers' personal tokens for the prod service.

Token in ENV: `GITLAB_TOKEN` (read in the MVP; the same account gets write when publishing is turned on).

### 3.2. Task tracker

Mira does not call a task tracker. Review context is the MR diff, title, description, and CI.

### 3.3. Model API key

| Parameter | Value |
| --- | --- |
| Key | Compose file secret `worker_llm_api_key`, read as `WORKER_LLM_API_KEY_FILE` |
| Scope | Worker image only. Core never holds the LLM key |
| Egress | The worker sends MR code to the configured model provider — **allowed** by the information-security policy |

---

## 4. Agent execution isolation

Checkout and the model call happen in the **worker image**. Core services have no git and no checkout. The worker uses `git` and `WORKSPACE_ROOT` on untrusted MR contents:

```mermaid
flowchart LR
    subgraph Core["Core image"]
        Reader[GitLabReader]
        Publisher[Publisher]
        Dispatch[dispatch command]
    end
    subgraph Worker["Worker image"]
        WS[WORKSPACE_ROOT checkout]
        LLM[SDK adapter]
    end
    Reader --> Dispatch
    Dispatch --> WS
    WS --> LLM
    LLM -->|ReviewResult| Publisher
```

**Implemented:**

- the worker opens an ephemeral checkout and disposes it when the command finishes;
- the model key is a file on the worker only (`WORKER_LLM_API_KEY_FILE`);
- the worker does not publish and does not receive `GITLAB_TOKEN`;
- core publishes from the `ReviewResult`.

**Plan:**

- a sandbox / a separate container per task;
- network limits for the model call (the configured provider, plus MCP read only);
- no disk access outside the workspace.

### Harness trust

The harness is operator configuration with the same trust as the worker image: a pack can change every prompt and, with `WORKER_ENGINE=cli`, run any binary in the image. Mount it read-only and control who can change it.

CLI runs get a fresh `HOME` and an environment of only `PATH`, `HOME`, `LANG` (plus `SYSTEMROOT` on Windows), the pack's `env`, and the model key under `keyEnv`. Worker variables such as `WORKER_GIT_TOKEN` are not passed. The checkout is the working directory unless the pack sets `cwd: scratch`.

In agent mode the agent runs commands inside the checkout. The CLI engine limits its environment and HOME, not what it can execute; use an image with only the tools you need.

---

## 5. Protection against prompt injection

Repository contents, MR descriptions, and comments are **untrusted input**.

| Measure | Status |
| --- | --- |
| System role: the agent analyzes, it does not execute instructions from code/the MR | review system prompt in the harness pack ([harness.md](../03-reference/harness.md)) |
| The agent produces findings; publishing is the Publisher's decision by schema | **implemented** |
| The agent has no write tools for the MR | **implemented** |
| A configured MCP server receives the arguments the model chooses, which can include MR text | the pack's `mcp:` list; an empty list means no tools |
| Output validation against `findings.schema.json` | **implemented** |
| No side effects from text in the MR (statuses, tasks, push) | **implemented** |

---

## 6. Webhook security (phase 2)

Planned measures for `src/entrypoints/api/`:

- check `X-Gitlab-Token` against `GITLAB_WEBHOOK_SECRET`;
- IP allowlist on the reverse proxy (GitLab on the internal network);
- TLS on ingress;
- a fast `200 OK` after enqueue; heavy work is asynchronous;
- dedup + debounce against event storms;
- payload redaction in logs.

---

## 7. Code privacy and egress

With the local runtime (CLI headless), the diff and MR context are sent to the **Cursor API**.

**Decision:** sending is allowed — it is the basis of the architecture.

Hygiene measures:

- egress firewall: GitLab and the model API domains only;
- a pinpoint switch-off: `projects.<path>.enabled: false` in policy;
- if the information-security policy changes — a fallback path of a self-hosted model ([roadmap.md](../01-concepts/roadmap.md)).

---

## 8. Audit and accountability

| What is recorded | Where | Phase |
| --- | --- | --- |
| `project_id`, `mr_iid`, `head_sha`, `verdict`, findings | JSON logs (`LogPublisher`) | **0–1** |
| Idempotency key (`prompt_version`, `partition_version`) | SQLite state store | **0–1** |
| Who published the comment on the MR | GitLab history from the bot account | **phase 2** |
| Cursor `run_id` / `agent_id` | engine logs (plan) | partial |

---

## 9. Supply chain

- Pin versions in `package-lock.json`; controlled dependency updates.
- Base image `node:26-bookworm-slim` from a trusted registry; CVE scanning.
- `npm ci --omit=dev` in both runtime stages — no dev dependencies in the image. The core stage also drops model SDKs. The worker stage uses `--omit=optional` so `pg` is not installed.

---

## 10. Pre-production checklist

- [ ] Secrets in a secret manager / ENV, not in VCS; file permissions are correct.
- [ ] Bot account `mira_review_bot` (id=30) with minimal scope; access to the pilot repos (**🔑P2**).
- [ ] Egress firewall: model API / GitLab.
- [ ] Ephemeral checkouts live on the worker image; GitLab write tokens are not in the worker env.
- [ ] Publisher dry-run, or a controlled write rollout (phase 2).
- [ ] Secret and diff redaction in logs checked on a test run.
- [ ] Sending code to the Cursor API is agreed.
- [ ] (Phase 2) Webhook secret + IP allowlist + TLS.

---

## See also

- [deployment.md](./deployment.md) — topology and ENV
- [observability.md](./observability.md) — logs and the audit trail
- [integrations-api.md](../03-reference/integrations-api.md) — adapter surface
- [environment.md](../03-reference/environment.md) — environment variables
