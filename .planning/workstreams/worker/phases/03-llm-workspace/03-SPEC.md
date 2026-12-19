# Phase 3 spec: LLM port, openai adapter, read-only workspace

**Requirements:** LLM-01, LLM-05, WS-01 · **Depends on:** Phase 2 · **Changes live behavior:** no

## Goal

Handlers can call a model through `LlmRunner` and read a pinned checkout
through `RepoWorkspace`. The `openai` adapter (on the `openai` SDK) matches
the legacy HTTP engine's request and error behavior, and the worker process
is wired with real providers.

## Deliverables

1. `src/adapters/llm/secret.ts`, `src/adapters/llm/redact.ts` (INTERFACES.md §6.2).
2. `src/adapters/llm/contract/` — the shared contract suite (`runLlmContractSuite`) and the fake OpenAI-compatible responses.
3. `src/adapters/llm/openai/` — `createOpenAiRunner` with profiles `generic` and `deepseek`, tool loop, JSON mode fallback.
4. `src/adapters/workspace/git/` — `GitWorkspaceProvider`, `gitEnv`, `readRepoRules`, `buildWorkspaceDirName`.
5. `src/config/worker.ts` extended to the full `WorkerConfig` (INTERFACES.md §7).
6. `src/entrypoints/worker/providers.ts` builds the real `LlmRunner` and `WorkspaceProvider` from config; the placeholders stay only for providers not implemented yet (`anthropic`, `cursor`, `opencode` → startup error `provider "<name>" is not available yet`).

## Behavior: openai adapter

Built on `new OpenAI({ baseURL, apiKey: async () => secret.read(), maxRetries: 0, fetch? })`.
One `run(task)`:

1. If `task.signal.aborted` → throw `LlmError('aborted', 'request aborted before start')` without a request.
2. `deepseek` profile and `task.model` not in `DEEPSEEK_MODELS` → `LlmError('model', 'Unsupported DeepSeek model "<model>". Use an official model id.')` without a request.
3. Messages: `task.messages` mapped 1:1 to `{ role, content }`.
4. JSON mode: when `task.output.type === 'json'`, send `response_format: { type: 'json_object' }` (same as legacy; `json_schema` is not used in this phase).
   If the first request fails with HTTP 400 and the error text contains `response_format`, resend once without `response_format` and keep it off for the rest of this run (later tool rounds).
5. Tools: when `task.tools` is set and `task.tools.list()` is non-empty, send `tools` (`type: 'function'`, `function: { name, description, parameters: inputSchema }`).
   Loop up to `MAX_TOOL_ROUNDS` (8) like legacy `#converse`:
   - reply without tool calls → done, return its content as text;
   - tool calls but no tools configured → `LlmError('output', 'LLM returned tool calls but no tools are configured')`;
   - round 8 still calling tools → `LlmError('output', 'LLM tool calls exceeded 8 rounds')`;
   - otherwise push the assistant echo (content + `tool_calls`) and one `tool` message per call with the tool result truncated to 32 KiB;
     argument JSON parse failure → tool content `Tool error: arguments are not JSON`; tool throw → `Tool error: <redacted message>` (truncated).
6. Per request options: `{ signal: task.signal, timeout: max(1, deadlineAt - now) }`.
7. `deepseek` profile request extras: `thinking: { type: 'enabled' }`, `reasoning_effort: 'high'`, `max_tokens: 65536`, `stream: false`.
   `finish_reason === 'length'` → `LlmError('truncated', 'LLM output truncated: finish_reason length')`. (The `generic` profile does not check `finish_reason`, as legacy.)
8. A non-empty `message.refusal` → `LlmError('refused', 'LLM rejected model: status code 200')`.
9. No choices / no message → `LlmError('output', 'LLM response has no choices')`.
10. Content text: string content as is; array content → join the `text` parts (copy legacy `contentText`).
11. Usage summed over every request of the run: `prompt_tokens` → `inputTokens`, `completion_tokens` → `outputTokens`, `total_tokens` → `totalTokens`,
    `prompt_tokens_details.cached_tokens` → `cacheReadTokens` (only if present), `completion_tokens_details.reasoning_tokens` → `reasoningTokens` (only if present).
    Omit `usage` when no response reported usage.

Error mapping (SDK error → `LlmError`); every message passes `redactSecrets(message, [currentKey])` and is truncated to 4000 chars:

| SDK error | code | message prefix |
| --- | --- | --- |
| `AuthenticationError` (401), `PermissionDeniedError` (403) | auth | `LLM rejected api key: status code <n>` |
| `NotFoundError` (404) or any 4xx whose text matches the legacy MODEL_ERROR regex | model | `LLM request failed: status code <n>` |
| `RateLimitError` (429) | rate-limit | `LLM request failed: status code 429` |
| other `APIError` with status ≥ 500 | network | `LLM request failed: status code <n>` |
| other `APIError` 4xx | output | `LLM request failed: status code <n>` |
| `APIUserAbortError` or `task.signal.aborted` | aborted | `LLM request aborted` |
| `APIConnectionTimeoutError` | timeout | `LLM request timed out` |
| `APIConnectionError` | network | `LLM connection failed: <message>` |
| anything else | internal | `<message>` |

`LlmError.status` is set for `APIError` cases.

## Behavior: git workspace

`open({ target, repo, signal })`:

1. `dir = path.join(root, buildWorkspaceDirName(target.projectId, target.mrIid, now()))`.
2. Credentials never appear in argv, in the URL, or in `.git/config`. They are passed per git call through env:
   `GIT_CONFIG_COUNT=1`, `GIT_CONFIG_KEY_0=http.extraHeader`, `GIT_CONFIG_VALUE_0=Authorization: Basic <base64(username:token)>`.
   The child env is built from `GIT_ENV_ALLOWLIST` only, plus `GIT_TERMINAL_PROMPT=0` and `GIT_CONFIG_NOSYSTEM=1`.
3. **fresh** mode:
   `git init --quiet <dir>` → `git -C <dir> remote add origin <repo.httpUrl>` →
   `git -C <dir> fetch --quiet --no-tags --filter=blob:none --depth=1 origin <baseSha> <headSha>`.
   If the fetch fails: retry once with branches
   `git -C <dir> fetch --quiet --no-tags --filter=blob:none origin <targetBranch> <sourceBranch>`.
4. **mirror** mode: bare cache `<mirrorCacheDir>/<mirrorKey(httpUrl)>.git` (create with `git init --bare --quiet` + `remote add origin` when missing),
   `git --git-dir=<mirror> fetch --quiet --no-tags --no-write-fetch-head --filter=blob:none origin <baseSha> <headSha>` (same branch fallback),
   then `git init --quiet <dir>` and write `<dir>/.git/objects/info/alternates` with `<mirror>/objects`.
5. Verify `git -C <dir> cat-file -e <headSha>^{commit}` and the same for `<baseSha>`. Missing → `WorkspaceError('missing-sha', 'commit <sha> is not reachable from origin')`.
6. `git -C <dir> -c advice.detachedHead=false checkout --quiet --detach <headSha>`.
7. Any other git failure → `WorkspaceError('checkout', 'git <subcommand> failed: <stderr redacted, max 400 chars>')`.
   `signal` aborted at any point → `WorkspaceError('aborted', 'checkout aborted')`.
8. On any failure the partially created `dir` is removed before the error propagates.

`diff()` = `git -C <dir> diff --no-color --no-ext-diff <baseSha> <headSha>` (cached). Equivalent to the legacy
`git diff origin/<target>...origin/<source>` because `baseSha` is GitLab's merge base.

`readRules()` = legacy `rulesTail(workspaceDir)` (AGENTS.md + `.cursor/rules` walk, realpath containment, `.env*` skipped, 48 KiB budget, truncation marker), copied verbatim.

`dispose()` = `rm(dir, { recursive: true, force: true })`, idempotent.

`sweep()` = remove entries under `root` whose name starts with `mira-work-` and whose mtime is older than `ttlMs` (default 6 h); returns the count. Called once at startup.

## Out of scope

- Review/describe/reply handlers (Phases 4–5).
- Cursor, Anthropic, OpenCode adapters (Phases 8–10).
- `json_schema` structured output for the openai adapter (later, behind a capability flag).

## Acceptance

- Contract suite green for `openai` (generic and deepseek profiles).
- Adapter tests: JSON-mode 400 fallback, tool loop (one round, limit, no tools), deepseek extras and truncation, refusal, usage summing.
- Workspace tests with a fake `GitRunner`: exact argv sequence for fresh and mirror; fallback to branches; missing SHA → `missing-sha`;
  the token is absent from every argv and present only in `GIT_CONFIG_VALUE_0`; env contains only allowlisted keys; cleanup after a throw;
  sweep removes only old `mira-work-*` entries.
- One real-git test against a local bare repository (no network) proving fetch by SHA, checkout, and diff.
- Human checkpoint: one credentialed dry-run of `createOpenAiRunner` against the current `LLM_BASE_URL` with a tiny prompt.

## Plans

- [x] [03-01](./03-01-PLAN.md) — secrets, redaction, contract suite
- [x] [03-02](./03-02-PLAN.md) — openai adapter (generic profile, JSON fallback, tool loop)
- [x] [03-03](./03-03-PLAN.md) — deepseek profile
- [x] [03-04](./03-04-PLAN.md) — git workspace provider and repository rules
- [x] [03-05](./03-05-PLAN.md) — full worker config and provider wiring
