# Requirements: Worker

**Core value:** model work runs in a stateless worker layer. `core` sends it full-context commands over RabbitMQ; the worker calls models only through SDK adapters and returns results; `core` publishes.

**Architecture:** [docs/04-architecture/worker-layer.md](../../../docs/04-architecture/worker-layer.md) · [Research](./RESEARCH.md)

| ID | Acceptance criterion | Phase |
| --- | --- | --- |
| CTR-01 | `src/contracts/worker/` defines `review`, `describe`, `reply` commands and their results with `schemaVersion: 1`. The codec rejects unknown versions, unknown kinds, malformed fields, and payloads over 1 MiB with a typed error; round-trip tests cover every kind. | 1 |
| CTR-02 | Lint fails when `core` imports `worker`, `worker` imports `core` or `adapters`, or `contracts` imports anything under `src/`. | 1 |
| RUN-01 | The worker runtime dispatches by `kind`, enforces `deadlineAt` with one `AbortController` per command, classifies failures (`transient`, `permanent`, `deadline`, `stale-input`, `invalid-command`), and always emits exactly one result per delivery. | 2 |
| RUN-02 | The worker acks a command only after the result publish is confirmed. A crash before ack redelivers it; an undecodable message goes to the dead-letter queue. Graceful shutdown stops intake and never acks an unfinished command. | 2 |
| RUN-03 | `src/entrypoints/worker/main.ts` starts with no `DATABASE_URL`, no GitLab write token, and no other route's keys; config validation fails fast on missing route settings. | 2 |
| WS-01 | `RepoWorkspace` checks out `repo.headSha` read-only, computes the diff from `diffRefs`, and reads repo rules (`AGENTS.md`, `.cursor/rules`, 48 KiB cap). The credential is not in the clone URL, argv, or logs; git children get an allowlisted env; the workspace is removed in `finally` and stale ones at startup. A missing SHA yields `stale-input`. | 3 |
| LLM-01 | `LlmRunner` port plus the `openai` adapter reach parity with `OpenAiChatEngine`: JSON mode with the 400 fallback, the `ToolCatalog` loop (8 rounds, 32 KiB results), no SDK retries, key read per call, deadline-driven timeout, usage reported. DeepSeek works as a provider profile of the same adapter (thinking, `max_tokens`, model allowlist). | 3 |
| LLM-05 | A shared adapter contract suite (fake servers and sanitized fixtures, no paid calls in CI) runs against every adapter: JSON output, text output, abort, auth error, timeout, usage, redacted errors, no secret in child env. | 3 |
| REV-01 | The `review` handler (partition, prompt, model, validation, aggregate, normalize, partial-failure degradations) produces the same `ReviewResult` as the legacy pipeline on golden fixtures. | 4 |
| DSC-01 | The `describe` handler returns a cleaned description (fence stripped, empty means `permanent` failure) from MR snapshot, diff, thread, and request note. | 5 |
| RPL-01 | The `reply` handler answers the mentioning note in context (thread, MR, diff, optional CI) and returns markdown text; it never emits findings JSON. | 5 |
| BRG-01 | `core` builds commands with full context (MR snapshot, `diffRefs`, CI evidence, thread, policy snapshot, pinned route/model), records them in a `worker_command` table, and publishes with confirms. | 6 |
| BRG-02 | `core` consumes results, keeps the first terminal result per `commandId`, drops results whose `headSha` is not the MR head, re-dispatches bounded transient failures, expires commands without a result after their deadline, and publishes per kind (review, description PATCH, thread reply, unavailable note). | 6 |
| BRG-03 | Core always dispatches to the worker. `rejectRetiredExecution` in `src/config/execution.ts` throws unless `MIRA_EXECUTION` is unset or `worker`. `rejectProjectList` throws when `MIRA_EXECUTION_PROJECTS` lists any project. Shadow compare is not a live mode. Rollback is the previous worker image tag (`docs/05-operations/worker-cutover.md` section 8), not an env flip to `inline`. The image-tag drill was not run. | 6 |
| OPS-01 | Dev compose runs api, poller, orchestrator, worker, Postgres, RabbitMQ. The worker image has git, prompts, profiles, and SDKs and no `pg`. Metrics and logs are labeled by route, kind, and outcome; payloads and logs contain no credentials or raw model output. | 6 |
| CUT-01 | The accepted cutover evidence is the dev-stack review in [06-05](phases/06-core-bridge/06-05-SUMMARY.md): MR 275, DeepSeek, `MIRA_PUBLISHER=gitlab`, summary published. On 2026-12-18 the human closed plan 07-02 as-is. The 10-day soak, reply, describe, and the image-tag rollback drill were not run. | 7 |
| LLM-02 | The `cursor` adapter runs an agent on the checkout with read-only tools (no shell, edit, MCP, web), `enableAgentRetries: false`, cancel on deadline, explicit `apiKey`, and passes the contract suite. | 8 |
| LLM-03 | The `anthropic` adapter (messages, JSON schema output, tool loop, `maxRetries: 0`, key function) passes the contract suite. | 9 |
| LLM-04 | The `opencode` adapter runs an embedded session on the checkout with `edit`, `shell`, `webfetch`, `websearch`, `external_directory` denied, no `ask` permissions, interrupt on deadline, credentials not in `process.env`, and passes the contract suite. | 10 |

## Definition of Done

- The accepted publication evidence is the 06-05 dev-stack review. Describe, reply, and the production soak were waived by the human on 2026-12-18.
- The worker process has no DB access and no GitLab write credential; this is checked by config tests and the compose file.
- Each enabled adapter passes the shared contract suite and one credentialed dry-run on the deployment target. CI never makes paid calls.

## Out of scope

- Removing legacy code from `core` — workstream `core`.
- Cross-provider fallback, voting, fan-out.
- Custom model MCP registry in JSON ([custom-model-mcp.md](../../../docs/01-concepts/custom-model-mcp.md)).
- New ChatOps grammar; `--full` gets a field in the contract (`mode`), but its behavior is specified separately.
