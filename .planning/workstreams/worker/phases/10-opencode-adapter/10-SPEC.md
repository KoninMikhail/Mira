# Phase 10 spec: OpenCode SDK adapter

**Requirements:** LLM-04 · **Depends on:** Phase 3 (enable on a route only after Phase 7) · **Changes live behavior:** no (a route uses it only when `WORKER_PROVIDER=opencode`)

## Goal

A worker route can run on `@opencode/sdk` 2.5.1. The `opencode` adapter
implements `LlmRunner` (INTERFACES.md §3.3) with one embedded OpenCode host per
worker process and one OpenCode session per `run()`. It passes the shared
contract suite (`runLlmContractSuite`, INTERFACES.md §6.2), denies every tool
action (including `edit`, `shell`, `webfetch`, `websearch`,
`external_directory`) with no `ask` rule, stops on the command deadline, keeps
the provider key out of `process.env`, and keeps worker secrets out of every
child process environment.

## Facts this spec relies on (verified in `node_modules`, `@opencode/sdk` 2.5.1)

- `OpenCode.create(options?)` returns a Promise host with `sessions`, `credential`, `permission`, `close()`
  (`node_modules/@opencode/sdk/dist/opencode.d.ts:16-31`). The host runs in process; no listener
  (`node_modules/@opencode/sdk/README.md:3`).
- `sessions.create({ title, location: { directory }, model: { id, providerID }, permissions: [{ action, resource, effect }] })`
  (`node_modules/@opencode/client/dist/promise/generated/types.d.ts:4835-4856`).
- `sessions.generate({ sessionID, prompt })` → `{ text, tokens: { input, output, reasoning, cache: { read, write } }, cost }`
  (`.../generated/client.d.ts:333-337`, `.../generated/types.d.ts:84-92`). The HTTP payload is **only** `prompt`
  (`node_modules/@opencode/protocol/dist/groups/session.js:540-548`): no system prompt, no JSON schema, no model override.
- `generate` is **one** model request without a tool loop and without mutating history
  (`node_modules/@opencode/core/dist/chunks/project-9tm73gyk.js:49-114`, `.../core/dist/types/session/generate.d.ts:33-36`).
  The model cannot read the checkout through tools in this mode.
- Every `generate` failure except a missing session reaches the client as `ServiceUnavailableError`
  `{ _tag, message: <provider error message>, service: 'session generation' }`
  (`node_modules/@opencode/server/dist/chunks/cors-f1td7t2y.js:307-308`). The client throws declared errors as
  `Error` objects with `name = _tag` and the body fields copied (`node_modules/@opencode/client/dist/chunks/service-timing-hb7gw1dt.js:2179-2184`);
  undeclared statuses become `ClientError('UnexpectedStatus', { cause: { status } })`, fetch failures and aborts become
  `ClientError('Transport')` (`.../service-timing-hb7gw1dt.js:42-57`, `.../generated/client-error.d.ts:1-8`).
  HTTP status codes of the upstream provider are **not** exposed; the adapter classifies the message text.
- `sessions.interrupt({ sessionID })` → `{ interrupted: boolean }` (`.../generated/client.d.ts:338`, `.../types.d.ts:170-172, 5081-5084`).
  Every client call accepts `{ signal }` (`.../generated/client.d.ts:7-12`).
- `credential.create({ integrationID, label, value: { type: 'key', key }, activate })`, `credential.remove({ credentialID })`
  (`.../generated/client.d.ts:213-219`, `.../types.d.ts:5895-5937`).
- Permission rules are evaluated last-match-wins in layers defaults → agent → session
  (`node_modules/@opencode/core/dist/types/permission/policy.d.ts:24-25`). Action names `edit`, `shell`, `webfetch`,
  `websearch`, `external_directory` exist in core (`node_modules/@opencode/core/dist/chunks/project-e1dz1x90.js:81`,
  `.../core/dist/types/file-access.d.ts:25`).
- Host options `config.directory`, `config.project`, `config.claude`, `instructions.claude`, `fs.filewatcher`
  (`node_modules/@opencode/server/dist/options.d.ts:4-54`). `config.project: false` disables project config discovery and
  project instruction discovery (`node_modules/@opencode/server/dist/chunks/cors-j4kdpfwz.js:193-203`,
  `node_modules/@opencode/core/dist/chunks/project-bnqjgdcp.js:62,84`). The default database is in memory (`README.md:74`).
- OpenCode spawns children with the full parent environment: the PTY copies `process.env`
  (`node_modules/@opencode/core/dist/chunks/project-5tnbqesh.js:149-154`) and git runs with `extendEnv: true`
  (`node_modules/@opencode/core/dist/chunks/project-xap71398.js:788`). Denying `shell` is therefore not enough to keep
  secrets out of children; secrets must not be in `process.env` at all.
- `TokenUsage.total = input + output + reasoning + cache.read + cache.write` (`node_modules/@opencode/schema/dist/token-usage.js:12-14`).
- The package `exports` map has no `./package.json` entry (`node_modules/@opencode/sdk/package.json:18-43`), so the version is read
  through `import.meta.resolve('@opencode/sdk')` (resolves to `.../dist/index.js`) and `../package.json` next to it.
- `await import('@opencode/sdk')` works on the repo Node (about 4 s to load), so the adapter imports the SDK lazily.

## Decisions taken in this spec

1. **Text generation through `sessions.generate`.** `sessions.prompt` returns an inbox entry, not text (RESEARCH.md
   "Gotchas"). `generate` returns text and usage in one call, which matches `LlmRunner.run`.
2. **Capabilities** `{ workspace: true, jsonSchema: false, tools: false }`. `workspace: true` makes the review handler pass
   `workspaceDir`, so the session runs on the checkout (LLM-04). `jsonSchema: false` because the HTTP payload carries
   no schema. `tools: false` because `generate` runs no tool loop.
3. **Messages are flattened into one prompt** (no system channel in the payload). Rules in "Behavior: prompt".
4. **Deny everything.** The session ruleset starts with `{ action: '*', resource: '*', effect: 'deny' }` and repeats an
   explicit deny for each of the five required actions at the end (last-match-wins, so the explicit denies win even if a
   later layer is added). No rule has `effect: 'ask'`. This is a superset of the ROADMAP list; `generate` needs no tool.
5. **Host isolation.** The host is created with `config: { directory: <private empty dir>, project: false, claude: false }`,
   `instructions: { claude: false }`, `fs: { filewatcher: false }`, default in-memory database. A repository cannot inject
   OpenCode config (providers, MCP servers, permissions) or instruction files into the session. The worker prompt already
   carries the repository rules (`RepoWorkspace.readRules()`).
6. **Credential.** The key is read from the `SecretSource` on every `run()`. When it differs from the key stored in the host,
   the adapter calls `credential.create({ integrationID: provider, label: 'mira-worker', value: { type: 'key', key }, activate: true })`
   and then removes the previous credential. Credential changes are serialized. The key is never written to `process.env`.
7. **Secret scrub at worker startup (all providers) — already done in plan 03-05 Task 3.** `main.ts` reads config from an env
   snapshot and `scrubProcessEnv(process.env)` (`src/entrypoints/worker/child-env.ts`) removes every `WORKER_*`, `MIRA_*`,
   `RABBIT_*` variable before the loop. The OpenCode PTY and git children inherit `process.env`, so this phase depends on it.
8. **Deadline.** The adapter passes `task.signal` to every SDK call, calls `sessions.interrupt` best-effort when the signal
   aborts, and rejects `run()` at once with `LlmError('aborted')`. It does not wait for the host to confirm.
9. **Error classification by message text** (status codes are not exposed). Table in "Behavior: errors".
10. **Fake host for tests.** The runner takes an optional `createHost` factory. `npm test` injects `FakeOpenCodeHost`
    (no network, no real host, no SDK import). The real host is exercised only by an opt-in test
    (`MIRA_OPENCODE_IT=1`) and by the human checkpoints.
11. **No port change.** `LlmTask.workspaceDir` already carries the checkout. When it is absent (for example the Phase 5
    assistant handlers do not pass it), the session uses a private empty directory.

## Behavior

### Host lifecycle (one per worker process)

- `createOpenCodeRunner(options)` is synchronous and creates nothing (no SDK import, no directory).
- First `run()`: `scratch = mkdtemp(join(scratchRoot ?? os.tmpdir(), 'mira-opencode-'))`, then `mkdir(scratch/config)` and
  `mkdir(scratch/empty)`, then `host = await (options.createHost ?? createSdkHost)({ configDir: scratch/config })`.
  The promise is memoized: concurrent first runs share one host. A failed start clears the memo (and removes the scratch
  dir) so the next `run()` retries; that run rejects with `LlmError('internal', 'opencode host failed to start\n<redacted detail>')`.
- `close()`: idempotent. Awaits the memoized host (if any), calls `host.close()` and ignores its error, removes the scratch
  dir (`rm(..., { recursive: true, force: true })`). After `close()`, `run()` rejects with `LlmError('internal', 'opencode runner is closed')`.
- The worker entrypoint already calls `await llm.close?.()` on shutdown (plan 03-05).

### One session per command (`run(task)`)

1. `task.signal.aborted` → `LlmError('aborted', 'request aborted before start')`; no host, no SDK call.
2. Runner closed → `LlmError('internal', 'opencode runner is closed')`.
3. Host: memoized start, raced against `task.signal`.
4. `key = options.apiKey.read()`; a throw → `LlmError('auth', 'LLM api key is unavailable\n<redacted message>')`.
5. Credential sync (decision 6), raced against `task.signal`.
6. `directory = task.workspaceDir ?? <scratch>/empty`.
7. `session = host.sessions.create({ title: 'mira-worker', location: { directory }, model: { id: task.model, providerID: options.provider }, permissions: OPENCODE_PERMISSIONS }, { signal: task.signal })`.
8. `result = host.sessions.generate({ sessionID: session.id, prompt: buildPrompt(task) }, { signal: task.signal })`, raced
   against `task.signal`; on abort: `void host.sessions.interrupt({ sessionID }).catch(() => undefined)`.
9. Return `{ text: result.text, usage: mapUsage(result.tokens) }`. Empty text is returned as is (same as the openai adapter);
   handlers decide what empty means.
10. Always, once a session exists: `void host.sessions.remove({ sessionID }).catch(() => undefined)` (not awaited).
11. Any error from steps 3–8 → `toOpenCodeLlmError(error, { secrets: [key], aborted: task.signal.aborted })`.
12. `task.tools` is ignored (`capabilities.tools === false`).

### Permission set (`OPENCODE_PERMISSIONS`, exact order)

| # | action | resource | effect |
| --- | --- | --- | --- |
| 1 | `*` | `*` | deny |
| 2 | `edit` | `*` | deny |
| 3 | `shell` | `*` | deny |
| 4 | `webfetch` | `*` | deny |
| 5 | `websearch` | `*` | deny |
| 6 | `external_directory` | `*` | deny |

### Prompt (`buildPrompt(task)`)

- Each message in order becomes one part: `system` and `user` → `content` as is; `assistant` → `Earlier assistant reply:\n<content>`.
- `task.output.type === 'json'` → append `OPENCODE_JSON_INSTRUCTION` =
  `Reply with one JSON object only. Do not wrap it in code fences and do not add any other text.`
- Parts joined with `\n\n`. Base contract task → `sys\n\nhi`.
- The adapter returns raw text. JSON is parsed and validated by the handler (INTERFACES.md §3.3), e.g. `parseReviewText`.

### Usage (`mapUsage(tokens)`)

`{ inputTokens: input, outputTokens: output, totalTokens: input + output + reasoning + cache.read + cache.write }`, plus
`cacheReadTokens` when `cache.read > 0`, `cacheWriteTokens` when `cache.write > 0`, `reasoningTokens` when `reasoning > 0`
(keys omitted otherwise — `exactOptionalPropertyTypes`).

### Errors (`toOpenCodeLlmError`)

Checked in this order. `detail` = `redactSecrets(String(error.message), secrets).trim()` truncated to 4000 chars. Message =
`<prefix>\n<detail>` (no newline when `detail` is empty).

| # | Condition | code | status | prefix |
| --- | --- | --- | --- | --- |
| 1 | `context.aborted` | aborted | — | `LLM request aborted` (no detail) |
| 2 | `error instanceof LlmError` | unchanged (same instance) | — | — |
| 3 | `name === 'ClientError'` and `reason === 'Transport'` | network | — | `opencode transport failed` |
| 4 | `name === 'ClientError'` and `reason === 'UnexpectedStatus'`, status = `cause.status` ≥ 500 | network | status | `LLM request failed: status code <n>` |
| 5 | same, status < 500 or missing | internal | status if a number | `LLM request failed: status code <n or unknown>` |
| 6 | `_tag === 'SessionNotFoundError'` | internal | — | `opencode session not found` |
| 7 | `_tag === 'ServiceUnavailableError'` → `classifyOpenCodeMessage(message)` | see below | — | see below |
| 8 | any other `Error` | internal | — | none (message = detail) |
| 9 | non-Error value | internal | — | none (message = `String(value)` redacted) |

`classifyOpenCodeMessage(message)` (first match wins; regexes are case-insensitive):

| Order | Regex | code | prefix |
| --- | --- | --- | --- |
| 1 | legacy `MODEL_ERROR` from `src/core/unavailable-review.ts` or `/model not found\|unknown provider/` | model | `LLM request failed` |
| 2 | `/rate.?limit\|too many requests\|\b429\b\|quota/` | rate-limit | `LLM request failed` |
| 3 | legacy `AUTH_ERROR` or `/\b40[13]\b\|api key/` | auth | `LLM rejected api key` |
| 4 | `/content.?(policy\|filter)/` | refused | `LLM refused the request` |
| 5 | `/output limit\|cut off\|truncat/` | truncated | `LLM output truncated` |
| 6 | `/timed? ?out\|timeout/` | timeout | `LLM request timed out` |
| 7 | legacy `NETWORK_ERROR` or `/\b5\d\d\b\|internal server error\|overloaded\|bad gateway\|unavailable/` | network | `LLM request failed` |
| 8 | otherwise | internal | `LLM request failed` |

### Secret isolation

- The provider key travels only `SecretSource.read()` → `credential.create` (host in-memory database). The adapter never
  writes to `process.env`; a test snapshots `process.env` around `run()`.
- Every error message passes `redactSecrets(..., [key])`.
- `scrubProcessEnv(process.env)` (plan 03-05) removes worker variables before the loop, so no child (OpenCode PTY,
  OpenCode git, the git workspace) can inherit them.
- The shell tool is denied by the session ruleset; an opt-in real-host test asks the OpenCode policy engine
  (`permission.create`) for `shell` and expects `deny`.

## Out of scope

- An agentic run that reads the checkout through tools (`sessions.prompt` + event stream). `generate` does not run tools.
- Custom OpenAI-compatible base URLs for OpenCode (`config.content` provider definitions). Only providers OpenCode knows
  by id (`WORKER_OPENCODE_PROVIDER`).
- Structured output (`jsonSchema`), tool catalogs (`task.tools`), MCP.
- Persistent OpenCode database, session recovery, plugins.
- Enabling an OpenCode route in production (after Phase 7, ops decision).
- Changing `LlmTask` or any other port.

## Acceptance

- `runLlmContractSuite('opencode', driver)` is green with `FakeOpenCodeHost` (nine scenarios, no network, no real host).
- Adapter tests: session input (location, model, permissions), no `ask` rule, explicit deny for `edit`/`shell`/`webfetch`/
  `websearch`/`external_directory`, fallback directory, one host per runner (concurrent first runs), host start retry,
  credential create/rotate/remove, interrupt + session removal on deadline, `close()` idempotent, prompt flattening, usage
  mapping, version `2.5.1`, capabilities.
- **Shell denied and no secret in a child:** a test asserts the shell deny rule the adapter sends and that `process.env` is
  unchanged and secret-free after `run()`; plan 03-05 Task 3 is done (its test proves a real child does not see a scrubbed secret); the opt-in real-host test (`MIRA_OPENCODE_IT=1`) gets `effect: 'deny'` from `permission.create`
  for `shell` and the four other actions.
- `createLlmRunner` returns the `opencode` runner for `provider: 'opencode'`; the "not available yet" error is gone for opencode.
- Human checkpoint (OD-5): provider id, integration id, model id, and egress verified on the deployment target; recorded.
- Human checkpoint: credentialed dry run returns `pong`, a wrong key gives `LlmError` `auth`, a 2 s deadline aborts in time; recorded.
- `npm run typecheck`, `npm run lint`, `npm test` green.

## Proposed INTERFACES.md additions

Must be applied to INTERFACES.md (by a human) **before** plan 10-01 starts; both plans check for them in Task 0. The exact
text is in the Phase 10 planning report: the opencode adapter block for §6.2 is repeated in plan 10-01 `<interfaces>`. The env scrub is §7 `child-env.ts`
(plan 03-05). No port (§3) changes and no new environment variables.

## Plans

- [x] [10-01](./10-01-PLAN.md) — opencode adapter: host port, errors, prompt and usage, runner, contract suite, opt-in real-host test
- [ ] [10-02](./10-02-PLAN.md) — provider wiring, docs, OD-5 and credentialed dry-run checkpoints
