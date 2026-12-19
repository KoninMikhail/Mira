# Phase 9 spec: Anthropic SDK adapter

**Requirements:** LLM-03 · **Depends on:** Phase 3 (plans 03-01, 03-02, 03-05) · **Changes live behavior:** no (a route uses it only when its worker runs with `WORKER_PROVIDER=anthropic`)

## Goal

A worker route can call Claude through `@anthropic-ai/sdk` 1.21.0 behind the
same `LlmRunner` port as the `openai` adapter. The adapter passes the shared
contract suite (`runLlmContractSuite`), reads the key on every request, never
retries inside the SDK, honors the command deadline, runs the
`WorkerToolCatalog` loop with `tool_use` blocks, uses structured output
(`output_config.format` json_schema) when the task carries a schema, and maps
usage and errors to `TokenUsage` and `LlmError`.

## Deliverables

1. `src/adapters/llm/anthropic/` — `createAnthropicRunner`, `AnthropicRunnerOptions`,
   `ANTHROPIC_DEFAULT_BASE_URL`, `ANTHROPIC_MAX_TOKENS` (index), `toLlmError` + `KeyReadError` (errors.ts),
   test helpers `messageReply` / `anthropicErrorReply` (anthropic-fake.ts).
2. `src/entrypoints/worker/providers.ts` — `provider: 'anthropic'` builds the runner instead of throwing
   `provider "anthropic" is not available yet`.
3. Proposed `INTERFACES.md` additions (§1 note, §6.2 block, §7 env row) — applied by the planner, not by the plans.

## Decisions taken in this spec

| # | Decision | Why |
| --- | --- | --- |
| D1 | One client per runner: `new Anthropic({ apiKey: async () => …, baseURL, maxRetries: 0, logLevel: 'warn', fetch? })`. | Same shape as the openai adapter. `apiKey` as a function is invoked before every request (`client.js:452-465`), so rotation needs no restart. |
| D2 | `baseURL` is **always** passed: `options.baseUrl` (trimmed, trailing `/` removed) or `ANTHROPIC_DEFAULT_BASE_URL = 'https://api.anthropic.com'`. | Without it the SDK reads `ANTHROPIC_BASE_URL` from the env or a credential profile (`client.d.ts:96-98, 286-291`). The worker must not depend on ambient env. |
| D3 | `logLevel: 'warn'` is pinned. | The default comes from `ANTHROPIC_LOG` (`client.d.ts:193-196`); `debug` would print request details to stdout (OPS-01: no payloads in logs). |
| D4 | `max_tokens` is required by the API (`messages.d.ts:5778`). The adapter sends the constant `ANTHROPIC_MAX_TOKENS = 32_000`. No env var. | Every model in the SDK `Model` union (`messages.d.ts:4021`, Claude 4.5 and later) accepts 32 000 output tokens. Making it configurable is an open question, not part of this phase. |
| D5 | Every request passes an explicit `timeout` (ms until `deadlineAt`, min 1) and `signal: task.signal`. | Required by the deadline rule, **and** without an explicit timeout the SDK throws `Streaming is required…` for `max_tokens` 32 000 (`messages.js:291-295`, `client.js:999-1006`). |
| D6 | All `system` messages are joined with `'\n\n'` into the top-level `system` string; `user`/`assistant` messages map 1:1 in order. | `system` is the documented top-level parameter (`messages.d.ts:5936`). |
| D7 | JSON output: `output_config: { format: { type: 'json_schema', schema } }` **only** when `task.output.type === 'json'` and `task.output.schema` is set. JSON without a schema is prompt-only; the handler parses and validates (INTERFACES §3.3). | `JSONOutputFormat` requires `schema` (`messages.d.ts:3771-3779`). Today's handlers send `{ type: 'json', schemaName }` without a schema (04-SPEC step 7). No prefill: some models reject a trailing assistant turn (`messages.d.ts:5792-5797`). |
| D8 | Structured-output fallback mirrors the openai `response_format` fallback: a 400 whose message contains `output_config` → resend once without `output_config` and keep it off for the rest of the run. | Parity with 03-SPEC step 4. The exact server wording is unverified; the human dry run records it. |
| D9 | `capabilities = { workspace: false, jsonSchema: true, tools: true }`. | Chat API; schema honored; tool loop in the adapter. |
| D10 | Tool loop limits are private copies `MAX_TOOL_ROUNDS = 8` and `TOOL_RESULT_MAX = 32 * 1024` inside `anthropic-runner.ts`. | The layer rule forbids importing `src/adapters/llm/openai/`. Same values as INTERFACES §6.2 and legacy `openai-chat-engine.ts:31-32`. |
| D11 | Tool errors set `is_error: true` on the `tool_result` block; the content text is the same as the openai adapter (`Tool error: <redacted message>`). | `ToolResultBlockParam.is_error` exists (`messages.d.ts:4677`). There is no "arguments are not JSON" case: `tool_use.input` is already parsed (`messages.d.ts:4860`). |
| D12 | A key-read failure (`SecretSource.read()` throws) → `LlmError('auth', 'LLM api key unavailable: <message>')`, no request. | The SDK wraps a throwing key function in `AnthropicError` with `cause` (`client.js:456-460`). The adapter throws a private `KeyReadError` so the mapping does not depend on SDK wording. |
| D13 | HTTP status mapping by `APIError.status` (number), not by subclass. | `APIError.generate` picks subclasses from a status map (`error.js:95-108, 318-335`); status numbers are stable and cover 529 `OverloadedError` (≥ 500). |
| D14 | Reuse `WORKER_LLM_API_KEY(_FILE)` and the optional `WORKER_LLM_BASE_URL`. No new env var. | INTERFACES §7 already allows `anthropic` without a base URL (03-05 test 6). |

## Behavior: anthropic adapter

`createAnthropicRunner({ apiKey, baseUrl?, fetch? })` returns a runner with
`name: 'anthropic'`, `version` = `@anthropic-ai/sdk/package.json` version (`'1.21.0'`),
capabilities from D9. One `run(task)`:

1. If `task.signal.aborted` → throw `LlmError('aborted', 'request aborted before start')`. No request.
2. Split messages (D6). `system` = system contents joined with `'\n\n'` (omit the key when there are none).
   `messages` = the other messages as `{ role, content }`. Empty → `LlmError('internal', 'LLM task has no user or assistant message')`. No request.
3. Tools: `defs = task.tools?.list() ?? []`. When `defs.length > 0`, send
   `tools: defs.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema }))`. No `tool_choice` (API default `auto`).
4. Structured output on (`useSchema`) when D7 holds.
5. Loop `round = 0 … MAX_TOOL_ROUNDS` (9 requests max):
   1. Body: `{ model: task.model, max_tokens: ANTHROPIC_MAX_TOKENS, messages: <conversation> }` + `system` when present
      + `tools` when `defs.length > 0` + `output_config` when `useSchema`.
   2. `client.messages.create(body, { signal: task.signal, timeout: Math.max(1, task.deadlineAt.getTime() - Date.now()) })`.
   3. On error: if `useSchema` and the error is an `Anthropic.APIError` with `status === 400` and its message contains `output_config` → `useSchema = false`, resend the same round once. Otherwise throw `toLlmError(error, { secret: lastKey, aborted: task.signal.aborted })`.
   4. `response.content` is not an array → `LlmError('output', 'LLM response has no content')`.
   5. Add `response.usage` to the run total (step 7).
   6. `stop_reason` checks, in this order:
      - `'refusal'` → `LlmError('refused', 'LLM refused the request: stop_reason refusal')`, plus ` (category <c>)` when `stop_details.category` is a string;
      - `'max_tokens'` or `'model_context_window_exceeded'` → `LlmError('truncated', 'LLM output truncated: stop_reason <value>')`;
      - `'pause_turn'` → `LlmError('output', 'LLM paused the turn: stop_reason pause_turn')`.
   7. `calls` = blocks with `type === 'tool_use'`. None → return `{ text, usage? }` where `text` = the `text` of every `type === 'text'` block joined with `''`.
   8. `defs.length === 0` → `LlmError('output', 'LLM returned tool calls but no tools are configured')`.
   9. `round === MAX_TOOL_ROUNDS` → `LlmError('output', 'LLM tool calls exceeded 8 rounds')`.
   10. Append `{ role: 'assistant', content: response.content }` (blocks echoed unchanged), then **one**
       `{ role: 'user', content: [<tool_result per call, same order>] }`. Each call runs sequentially:
       `await task.tools.call(call.name, call.input)` → `{ type: 'tool_result', tool_use_id: call.id, content: truncate(result, TOOL_RESULT_MAX) }`;
       a throw → `{ type: 'tool_result', tool_use_id: call.id, content: truncate('Tool error: ' + redactSecrets(message, [lastKey]), TOOL_RESULT_MAX), is_error: true }`.
6. `lastKey` is set by the `apiKey` function each time the SDK asks for the key (D1).
7. Usage (per response, then summed over the run; omit `usage` when no response had a `usage` object):

| `Usage` field (`messages.d.ts:4897-4943`) | `TokenUsage` |
| --- | --- |
| `input_tokens + (cache_creation_input_tokens ?? 0) + (cache_read_input_tokens ?? 0)` | `inputTokens` (total input, as the SDK doc says at `messages.d.ts:3955-3956`) |
| `output_tokens` | `outputTokens` |
| `inputTokens + outputTokens` | `totalTokens` |
| `cache_read_input_tokens` when it is a number | `cacheReadTokens` |
| `cache_creation_input_tokens` when it is a number | `cacheWriteTokens` |
| `output_tokens_details.thinking_tokens` when it is a number | `reasoningTokens` |

An optional field appears in the sum only if at least one response reported it as a number.

### Error mapping (`toLlmError`)

Every message passes `redactSecrets(text, [secret])` and the detail is trimmed and truncated to 4000 chars.
Status messages are `${prefix}\n${detail}` (no newline when the detail is empty), as in the openai adapter.
`LlmError.status` is set for every row with a status. Checked in this order:

| # | Condition | code | message |
| --- | --- | --- | --- |
| 1 | `context.aborted` | aborted | `LLM request aborted` |
| 2 | `Anthropic.APIUserAbortError` | aborted | `LLM request aborted` |
| 3 | `Anthropic.APIConnectionTimeoutError` | timeout | `LLM request timed out` |
| 4 | `Anthropic.APIConnectionError` | network | `LLM connection failed: <detail>` |
| 5 | `Anthropic.APIError`, status 401 or 403 | auth | `LLM rejected api key: status code <n>` |
| 6 | status 402 (billing) | auth | `LLM request failed: status code 402` |
| 7 | status 404 | model | `LLM request failed: status code 404` |
| 8 | status 408 | timeout | `LLM request failed: status code 408` |
| 9 | status 429 | rate-limit | `LLM request failed: status code 429` |
| 10 | status ≥ 500 (500, 503, 529, …) | network | `LLM request failed: status code <n>` |
| 11 | other 4xx whose message matches `MODEL_ERROR` | model | `LLM request failed: status code <n>` |
| 12 | other 4xx | output | `LLM request failed: status code <n>` |
| 13 | `Anthropic.AnthropicError` whose `cause` is a `KeyReadError` | auth | `LLM api key unavailable: <cause message>` |
| 14 | anything else | internal | `<redacted message>` |

`MODEL_ERROR` is copied verbatim from `src/adapters/llm/openai/errors.ts` (itself a copy of `src/core/unavailable-review.ts:21-22`).
Runtime classification of the codes is unchanged (02-SPEC table): auth/model/refused/truncated permanent, the rest transient, aborted → deadline.

## Test fake

No network in `npm test`. The Anthropic client takes `fetch` (`client.d.ts:132`); tests inject
`OpenAiFake.fetch` from `src/adapters/llm/contract/` (it is a generic `fetch` fake: records the request,
returns the next canned `{ status, body }` as JSON, honors `init.signal`, supports `hang`). The new helpers in
`anthropic/anthropic-fake.ts` build Messages API bodies:

- `messageReply(content, options?)` → `200` with `{ id, type: 'message', role: 'assistant', model, content, stop_reason, stop_sequence: null, stop_details, container: null, diagnostics: null, usage }`;
- `anthropicErrorReply(status, message, type?)` → `{ type: 'error', error: { type, message }, request_id: 'req_test' }`.

Verified with a throwaway probe against the installed SDK (not committed): a request goes to `<baseURL>/v1/messages` with
`authorization: Bearer <key>`, body keys exactly `max_tokens, messages, model, system`; the key function runs on every
request; a 500 body message appears in `error.message`; an aborted signal gives `APIUserAbortError`; an elapsed timeout gives
`APIConnectionTimeoutError`; a throwing key function gives `AnthropicError` with `cause`.

## Out of scope

- Streaming (`messages.stream()`). Note: Node's built-in `fetch` has a 300 s headers timeout, so a non-streaming call that
  thinks longer than 5 minutes fails as a connection error (`network`, transient). Same limit as the legacy engine; follow-up if dry runs hit it.
- Extended/adaptive thinking, `effort`, prompt caching (`cache_control`), server tools (web search, code execution), Batches, Bedrock/Vertex/Foundry clients.
- Sending a review JSON schema from the handlers (Phase 4 handlers send no `schema`; enabling it is a handler change).
- Changing the openai adapter or moving `MAX_TOOL_ROUNDS` / `TOOL_RESULT_MAX` into a shared file.
- Enabling an anthropic route in production (after Phase 7).

## Acceptance

- `runLlmContractSuite('anthropic', driver)` green (all nine scenarios).
- Adapter tests green: request shape, default base URL ignores `ANTHROPIC_BASE_URL` / `ANTHROPIC_API_KEY`, system join, key rotation,
  key-read failure, structured output on/off and 400 fallback, stop reasons, text joining, usage mapping and summing, explicit timeout,
  no SDK retry, tool loop (one round, parallel calls, error, truncation, round limit, no tools, abort mid-loop).
- `createLlmRunner` returns an `anthropic` runner for `provider: 'anthropic'`; `cursor` / `opencode` still throw.
- `rg -n "maxRetries: 0" src/adapters/llm/anthropic` → one match. No file under `src/adapters/llm/anthropic/` imports `../openai/`.
- Human checkpoint: one credentialed dry run (text, json_schema, one tool round) recorded in `09-02-SUMMARY.md`. Never in CI.

## Plans

- [x] [09-01](./09-01-PLAN.md) — error mapping, runner (messages, structured output, usage), tool loop, contract suite
- [ ] [09-02](./09-02-PLAN.md) — provider wiring, reference docs, credentialed dry run
