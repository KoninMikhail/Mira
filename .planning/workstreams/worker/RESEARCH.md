# Research: Worker baseline (2026-12-16)

The findings below come from the source code, not from `docs/_ai` or older `.planning` files. Line numbers are as of commit `0c36d30`.

## Live path today

- `src/entrypoints/main.ts` is the only composition root. `ROLE=api|poller|worker` (`main.ts:111-122`). Store and queue are created before the role branch (`main.ts:197-198`), so every role opens the DB.
- The queue is `{prefix}.review` with a thin `ReviewJob` `{ projectId, mrIid, headSha, trigger, enqueuedAt }` (`src/core/domain/index.ts:41-54`, `main.ts:620-627`). Ack is sent after the handler; nack discards (`rabbit-queue.ts:136-164`); there is no DLQ.
- The `worker` role runs `createReviewPipeline` (`src/core/orchestrator/pipeline.ts:123-274`):
  1. policy;
  2. CI classify (GitLab) with presence and a 30 s in-process re-enqueue (`main.ts:228-234`);
  3. `StateStore.seen` (DB);
  4. `ContextBuilder.build` (GitLab MR read + `git clone` + `git diff origin/target...origin/source`);
  5. CI traces;
  6. partition;
  7. `engine.review` per unit;
  8. aggregate and normalize;
  9. `Publisher.publish` (GitLab + DB `ignored`);
  10. `StateStore.record` (DB);
  11. cleanup.
- DB calls on the worker path: `seen`, `record`, `ignored` (GitLab publisher only), and `mira_queue_pending` claim/release when `DATABASE_URL` is set (`main.ts:694-712`, `dedup.ts:45-62`).

## Assistant kinds

- `@mira` replies and description rewrites run inline in `api` through `handleMrNote` (`src/core/assistant/handle-note.ts:90-296`). They are never queued. Only `@mira review` enqueues (`trigger: 'chatops'`).
- Description rewrite: grammar in `src/core/chatops/parse.ts:24-26`, `PUT .../merge_requests/:iid { description }` (`writer.ts:131-135`), and a fixed Russian confirmation (`handle-note.ts:64-65`).
- Reply context: MR, diff, and one discussion. No CI, no other discussions (`render-prompt.ts:36-49`).
- Prompts: `prompts/review.v1.md` (header `review.v4`), `prompts/assistant.v1.md` (all three assistant channels). Profiles: `profiles/*.md`.

## Typed delivery (not live)

- `main.ts` does not import `core/typed-delivery`, `core/routing`, `typed-route-gateway.ts`, or `typed-http-admission.ts`. `npm test` does not run `test/integration/typed-delivery.test.ts`.
- `handleTypedWake` (`src/core/typed-delivery/worker.ts:142-179`) claims and commits Postgres ledger rows. The wake message carries ids, route, and model only (`dispatch.ts:23-40`). There is no result message, no consume loop, no ack on the typed broker, and no republisher for `dueAt`.
- Reusable:
  - envelope versioning and decode errors (`src/core/routing/envelope.ts:68-136`);
  - the route catalog and resolution (`src/core/routing/*`, `src/config/route-catalog.ts`);
  - the confirm helper (`src/adapters/queue/rabbit/typed-confirm-publish.ts:32-62`);
  - retry classification (`worker.ts:49-117`).
- Conflict: the worker needs the DB, the message is a pointer, and there is no result channel.

## LLM layer

- `OpenAiChatEngine` (raw `fetch`, `{LLM_BASE_URL}/chat/completions`) behaviour:
  - JSON mode, with a resend without it when a 400 mentions `response_format`;
  - two attempts on invalid JSON only;
  - 600 s timeout;
  - a tool loop of 8 rounds with results capped at 32 KiB;
  - the key read per request;
  - a rules tail from the checkout, 48 KiB (`openai-chat-engine.ts:117-486`).
- `DeepSeekDirectEngine` is used only by `typed-dev-deepseek.ts`. It has a fixed URL, a model allowlist, thinking, and `max_tokens: 65536`.
- `openai`, `@anthropic-ai/sdk`, `@cursor/sdk`, `@opencode/sdk` are installed and not imported. `@modelcontextprotocol/sdk` is used (tool catalog, operator MCP).
- `git` is the only `child_process` spawn. Git children inherit the full env (`checkout.ts:109`). The token is in the clone URL (`checkout.ts:47-53`).

## Installed SDK capabilities

| | `openai` 7.74.1 | `@anthropic-ai/sdk` 1.21.0 | `@cursor/sdk` 1.6.0 | `@opencode/sdk` 2.5.1 |
| --- | --- | --- | --- | --- |
| JSON | `response_format` json_schema | `output_config.format` json_schema | `send({ outputSchema })` | none |
| Workspace | no | no | `local.cwd`, tool allow/deny lists, or `local.fs` + `readOnlyFs` | `location.directory` + permission rules |
| Abort | `signal` | `signal` | `run.cancel()` | `sessions.interrupt` |
| Retries | default 2 → set 0 | default 2 → set 0 | `enableAgentRetries` default true → set false | none on client |
| Key per call | `apiKey` function | `apiKey` function | `CursorCredentialProvider` | stored credential |
| Children | none | none | sandbox, `rg`; shell if enabled | PTY with `{ ...process.env }` |

Gotchas:

- **Cursor.** The tool allowlist must be re-applied on resume, and `task` subagents keep their own tools.
- **OpenCode.** `prompt` does not return text (use `generate`), and any `ask` permission hangs a headless run.
- **Both agent SDKs.** They need explicit disposal.

## Deploy

- `deploy/docker-compose.dev.yml` and `docker-compose.prod.yml` match `src/`: Postgres and RabbitMQ, all roles with DB access.
- `deploy/docker-compose.yml`, `deploy/Dockerfile`, and `scripts/app/gen-secrets.sh` still describe `cursor-agent` and `CURSOR_API_KEY`, and do not set `LLM_*`.
- `loadConfig` requires `LLM_*` and the GitLab token for every role, including the poller (`src/config/index.ts:31-46`).

## Legacy defects not to port

| Defect | Where |
| --- | --- |
| `handled` is process-local, so the worker's `onCiMayChange` never reaches the poller | `main.ts:210, 228-237, 329` |
| Queue dedup key ignores trigger and prompt version | `rabbit-queue.ts:13-15` |
| `--full` parsed, not used; `reviewOn.manual` unused | `handle-note.ts:151-156`, `policy/types.ts:20-25` |
| `.mira/context.json` written, never read | `context-builder.ts:123-130` |
| `gcWorkspaces` never called | `workspace.ts:54` |
| Worker calls `GET /user` at boot without `GITLAB_BOT_USERNAME` | `main.ts:200, 432-441` |
