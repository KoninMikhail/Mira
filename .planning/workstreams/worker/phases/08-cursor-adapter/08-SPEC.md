# Phase 8 spec: Cursor SDK adapter

**Requirements:** LLM-02 (and LLM-05 for the contract suite) · **Depends on:** Phase 3 (enable on a route only after Phase 7) · **Changes live behavior:** no (a route must set `WORKER_PROVIDER=cursor`)

## Goal

A worker route can run on `@cursor/sdk` 1.6.0. The `cursor` adapter runs one
local Cursor agent per `LlmTask` against a **read-only view of the checkout**,
with no shell, no edits, no MCP, no web, no subagents, no SDK retries, an
explicit API key read on every run, and cancellation at the command deadline.
It passes the shared contract suite (`runLlmContractSuite`) without network
access, and no worker secret is visible to any child process.

## Deliverables

1. `src/adapters/llm/cursor/glob.ts`, `checkout-fs.ts` — a read-only SDK `FileSystem` over the checkout directory (plan 08-01).
2. `src/adapters/llm/cursor/errors.ts`, `cursor-runner.ts`, `cursor-fake.ts`, `index.ts` — `createCursorRunner` and its contract tests (plan 08-02).
3. `providers.ts` builds the cursor runner (plan 08-03). The env snapshot and `scrubProcessEnv` (`child-env.ts`) ship earlier, in plan 03-05 Task 3, for every provider.
4. `docs/04-architecture/worker-layer.md` §8 cursor column updated to the design below (plan 08-03).
5. INTERFACES.md §6.2 / §7 additions (text delivered with this spec; added by the planner before 08-01 starts).

## Decisions taken in this spec

| ID | Decision | Why |
| --- | --- | --- |
| D-1 | The checkout is given to the agent through `local.fs` (our read-only `FileSystem` over `task.workspaceDir`), **not** through `local.cwd`. `local.cwd` is a throwaway per-run state directory. | Under `fs` the SDK registers no Shell, ReadLints, SemanticSearch or other host tools, runs no hooks, and never shows host git status (`options.d.ts:494-503`, README "Run a local agent on a FileSystem"). Our tree enforces containment we can test: no path outside the checkout, no symlink, no `.git`. With `local.cwd` the built-in Read tool could follow a committed symlink to `/run/secrets/...` or read any host path; that cannot be verified from the typings. |
| D-2 | Tool allowlist `tools: ['read', 'grep', 'glob', 'ls']` when a workspace is given, `tools: []` otherwise. | `tools` is an allowlist; omitting `mcp` disables MCP and custom tools; omitting `task` disables subagents; `shell`, `edit`, `delete`, `webSearch`, `webFetch` are not listed (`options.d.ts:780-810`). |
| D-3 | `local.settingSources: []`. No project, user, team, MDM or plugin settings are loaded. | Repository rules are untrusted input (README warns to leave `"project"` out for untrusted trees); the handlers already add repo rules to the prompt via `RepoWorkspace.readRules()`. |
| D-4 | `systemPrompt` is **not** used. All `task.messages` contents are joined with `\n\n` into the one user message. A message with role `assistant` is rejected. | `systemPrompt` is enabled per account server-side; without access the first send fails (`options.d.ts:852-854`). Handlers only send `system` + `user`. |
| D-5 | API key: `apiKey: options.apiKey.read()` as a **string**, read once per `run`, on a fresh agent per run. | A `CursorCredentialProvider` is memoized per instance and reused until 5 min before `expiresAt` (`options.d.ts:11-20`); a plain string per fresh agent is the simplest way to honor "key read on every call". Passing the key explicitly also stops the SDK from falling back to `CURSOR_API_KEY` and friends (`options.d.ts:757-763`). |
| D-6 | One agent per run; per-run `local.store = new JsonlLocalAgentStore(<runDir>/store)`, `local.cwd = <runDir>`; `<runDir>` is removed in `finally`. `stateRoot` is wiped once, lazily, before the first run of a runner. | No SQLite dependency, no unbounded growth of agent history, crash leftovers cleaned on the next start. |
| D-7 | `local.enableAgentRetries: false`. Deadline = `task.signal` abort **or** a local timer at `task.deadlineAt`, whichever first; both call `run.cancel` and reject immediately. | "no SDK retry"; the default is `true` (`options.d.ts:430-435`). |
| D-8 | `outputSchema` is sent only when `task.output.type === 'json'` **and** `task.output.schema` is set **and** `schema.type === 'object'`. Capabilities: `{ workspace: true, jsonSchema: true, tools: false }`. | The SDK rejects non-object roots before the run (`agent.d.ts:103-106`). The Phase 4 review handler sends `schemaName: 'review'` without a schema today, so review JSON is still parsed from text; sending the review schema is a handler follow-up (see Out of scope). |
| D-9 | `capabilities.tools = false`: `WorkerToolCatalog` is not bridged in this phase. | Bridging needs `customTools`, which only work when the `mcp` capability group is enabled (`options.d.ts:796-799`); enabling `mcp` widens the attack surface. |
| D-10 | No new environment variable. The Cursor API key uses `WORKER_LLM_API_KEY` / `WORKER_LLM_API_KEY_FILE` via `secretFromEnv`; `WORKER_LLM_BASE_URL` is ignored for `cursor`; state lives in `path.join(config.workspaceRoot, 'cursor-state')`. | Reuse INTERFACES §7. `cursor-state` does not start with `mira-work-`, so the git workspace sweep never touches it. |
| D-11 | `main.ts` takes `const env = { ...process.env }`, passes `env` to every config/secret reader, then calls `scrubProcessEnv(process.env)` before the loop starts, for **every** provider. | The SDK spawns children with `env: r.env ?? process.env` (`node_modules/@cursor/sdk/dist/esm/187.js`, minified line 1, search `env:he(r.env??process.env)`); `local` options have no env setting. Removing worker variables from `process.env` is the only isolation we control. Env-based secrets cannot rotate inside a running process anyway, so the snapshot loses nothing; `_FILE` secrets are still re-read per call. |

## Behavior: `createCursorRunner(options).run(task)`

Constants: `CURSOR_READ_TOOLS = ['read', 'grep', 'glob', 'ls']`, `ERROR_DETAIL_MAX = 4000`.

1. `task.signal.aborted` → throw `LlmError('aborted', 'LLM request aborted')`. No key read, no agent.
2. Any `task.messages[i].role === 'assistant'` → throw `LlmError('internal', 'cursor adapter does not support assistant messages')`. No key read, no agent.
3. `key = options.apiKey.read()`. A throw → `LlmError('auth', 'LLM api key is unavailable: <redacted message>')`. No agent.
4. `prompt = task.messages.map((m) => m.content).join('\n\n')`.
5. `await prepared` where `prepared ??= rm(stateRoot, { recursive: true, force: true }).then(() => mkdir(stateRoot, { recursive: true }))` (one promise per runner, shared by concurrent runs).
6. `runDir = await mkdtemp(path.join(stateRoot, 'run-'))`.
7. Stop wiring: `stopReason: 'aborted' | 'timeout' | undefined`. `task.signal` `abort` listener sets `'aborted'`; a timer of `clamp(deadlineAt - now, 1, 2_147_483_647)` ms sets `'timeout'`. The first one wins, calls `run?.cancel()` (errors swallowed) and rejects the `stopped` promise with `LlmError('aborted', 'LLM request aborted')` or `LlmError('timeout', 'LLM request timed out')`. This wiring is installed **before** step 5 (and checks `task.signal.aborted` once right after registering), so an abort during steps 5–6 is not lost.
8. `agent = await Promise.race([createAgent(agentOptions), stopped])` with:
   ```ts
   {
     apiKey: key,
     model: { id: task.model },
     tools: task.workspaceDir === undefined ? [] : [...CURSOR_READ_TOOLS],
     local: {
       cwd: runDir,
       store: new JsonlLocalAgentStore(path.join(runDir, 'store')),
       fs: task.workspaceDir === undefined ? emptyFs() : createCheckoutFs(task.workspaceDir, { maxFileBytes }),
       settingSources: [],
       enableAgentRetries: false,
     },
   }
   ```
   No `mcpServers`, `systemPrompt`, `cloud`, `agents`, `disallowedTools`, `sandboxOptions`, `customTools`, `name`. If `stopped` wins, the still-pending create promise gets `.then((a) => a.close(), () => {})`.
9. `run = await Promise.race([agent.send(prompt, sendOptions), stopped])`; `sendOptions` = `{ outputSchema }` when D-8 applies, else `{}`. If `stopped` wins, the pending send gets `.then((r) => r.cancel(), () => {})`.
10. `result = await Promise.race([run.wait(), stopped])`.
11. Map `result.status`:
    - `finished` → `text = result.structuredOutput !== undefined ? JSON.stringify(result.structuredOutput) : (result.result ?? '')`; return `{ text, usage? }`.
    - `cancelled` → `stopReason` set: the matching stop error; otherwise `LlmError('aborted', 'LLM run was cancelled')`.
    - `error` → table "Run error mapping".
12. Any throw from steps 8–10 that is not already an `LlmError` → `toCursorLlmError(error, { secret: key, stopReason })`.
13. `finally`: clear the timer, remove the abort listener, `agent?.close()` inside `try/catch`, `await rm(runDir, { recursive: true, force: true }).catch(() => {})`.

Usage (`result.usage`, SDK `TokenUsage` with `inputTokens`, `outputTokens`, `cacheReadTokens`, `cacheWriteTokens`, `totalTokens`, `reasoningTokens?`, `usage-types.d.ts:42-49`):
`inputTokens`, `outputTokens`, `totalTokens` copied; `cacheReadTokens` / `cacheWriteTokens` only when `> 0`; `reasoningTokens` only when defined. No `result.usage` → no `usage` key.

`close()` → `await disposeStores()` (default `Agent.disposeLocalStores()`, `stubs.d.ts:89`).

### Error mapping (`toCursorLlmError`)

`detail = truncate(redactSecrets(String(error.message ?? '').trim(), [secret]), 4000)`. `statusPart = error.status === undefined ? '' : ': status code <status>'`.
Final message = `prefix` + (`detail` ? `'\n' + detail` : ''). `LlmError.status` = `error.status` when it is a number. Check rows top to bottom:

| # | Condition | code | prefix |
| --- | --- | --- | --- |
| 1 | `stopReason === 'aborted'` | aborted | `LLM request aborted` (no detail) |
| 2 | `stopReason === 'timeout'` | timeout | `LLM request timed out` (no detail) |
| 3 | `error instanceof AuthenticationError` | auth | `LLM rejected api key` + statusPart |
| 4 | `error instanceof RateLimitError` | rate-limit | `LLM request failed` + statusPart |
| 5 | `error instanceof RunLimitReachedError` | truncated | `LLM run limit reached` |
| 6 | `error instanceof ConfigurationError` and `/model/i.test(error.message)` | model | `LLM model rejected` + statusPart |
| 7 | `error instanceof ConfigurationError` | internal | `LLM request rejected` + statusPart |
| 8 | `error instanceof NetworkError` | network | `LLM request failed` + statusPart |
| 9 | `error instanceof CursorSdkError` (AgentBusy, UnknownAgent, FeatureUnavailable, AgentNotFound, …) | internal | `LLM request failed` + statusPart |
| 10 | anything else | internal | `''` — message is `detail`, or `unknown error` when empty |

### Run error mapping (`status === 'error'`, `result.error = { message, code? }`)

| `result.error?.code` | code | message |
| --- | --- | --- |
| `structured_output_not_json`, `structured_output_schema_mismatch` | output | `LLM output does not match the schema: <code>` + `\n` + detail |
| `run_limit_reached` (`RUN_LIMIT_REACHED_CODE`) | truncated | `LLM run limit reached` + `\n` + detail |
| anything else or missing | internal | `LLM run failed` + (code ? ` (<code>)` : '') + `\n` + detail |

`detail` is the redacted, truncated `result.error?.message` (omit the newline when empty). Unknown run errors are `internal`, which the runtime classifies as transient (02-SPEC), so they get the bounded core retry.

## Behavior: `createCheckoutFs(rootDir, { maxFileBytes = 1_048_576 })`

A `FileSystem` (`filesystem/types.d.ts:147-194`) over a host directory:

- **Paths.** Input `p` (`undefined`, `''`, `'/'` = root). `rel = path.posix.normalize('/' + p.replaceAll('\\', '/')).slice(1)` with trailing `/` removed; `..` cannot climb above the root. A path containing `\0`, or with any segment equal to `.git`, is **missing**. Output paths are absolute posix (`/src/a.ts`).
- **No symlinks.** A path is usable only if `realpath(host) === path.join(realRoot, ...segments)` (`realRoot = realpath(rootDir)`, computed once). Otherwise it is missing. Walks use `readdir(dir, { withFileTypes: true })` and skip symlink entries and `.git`.
- `list(prefix, { excludes, limit, maxDepth })`: all files under `prefix` (a file prefix → empty), excludes applied, sorted by plain string comparison, `maxDepth` collapse to `{ path, kind: 'directory' }` (deduplicated), then `limit`. `size` = byte length.
- `stat(path)`: `{ kind: 'file' | 'directory' | 'missing' }`.
- `glob(pattern, dir, { limit })`: files from `list(dir)` whose path relative to `dir` matches `compileGlobPattern(pattern)`; a throwing pattern matches nothing.
- `read(path)`: missing or a directory → `FileNotFoundError(path)` (message `not found: <path>`); size `> maxFileBytes` → `PathError(path, 'file too large: <path> (<size> bytes, limit <max>)')`; a NUL byte in the first 8000 bytes → `Uint8Array`, else UTF-8 string.
- `grep({ pattern, path, glob, excludes, caseInsensitive, maxResults })`: `new RegExp(pattern, caseInsensitive ? 'i' : '')`, a throw → `InvalidGrepPatternError(pattern, path ?? '/', 'invalid grep pattern: <pattern>')`. Scope = one file or a directory walk. Slash-free `glob` matches the basename, otherwise the path relative to the scope. Skips binary and too-large files. Lines split on `/\r?\n/`, 1-based. Stops at `maxResults`.
- `write`, `delete` → `ReadOnlyMountError(path)`.
- Excludes: a file is excluded when a slash-free pattern matches any segment of its root-relative path, or a pattern with `/` matches its root-relative path or the root-relative path of any ancestor directory.
- `compileGlobPattern` is a verbatim copy of `src/core/partition/glob.ts` (`**`, `*`, `?`; no braces). Brace globs such as `*.{ts,tsx}` match nothing — acceptable for this phase.

## Behavior: environment isolation

Shipped by plan 03-05 Task 3 for every provider (this phase only depends on it):
`scrubProcessEnv(env)` deletes, in place, every key that starts with `WORKER_`, `MIRA_` or `RABBIT_`, plus `CURSOR_API_KEY`, `CURSOR_API_KEY_FILE`, `CURSOR_SERVICE_ACCOUNT_KEY`, `GROK_BUILD_API_KEY`, and returns the removed names sorted.
`main.ts`: `const env = { ...process.env }` first; `loadWorkerConfig(env)`, `createLlmRunner(config, env)`, `createWorkspaceProvider(config, env)` and every other env read use `env`; then `scrubProcessEnv(process.env)` and log `worker.env_scrubbed` with `{ removed }` (names only) before `runWorkerLoop`.

## Out of scope

- Bridging `WorkerToolCatalog` (MCP tools) into the agent (D-9).
- Sending the review JSON schema from the review handler (Phase 4 follow-up; the adapter already supports it).
- `sandboxOptions`, `onToolApproval`, `autoReview`, `limits`, `teamId`, cloud agents.
- Enabling a production route on `cursor` (after Phase 7, with the human checkpoint results).
- Brace expansion in globs.

## Acceptance

- `runLlmContractSuite('cursor', driver)` green with an injected fake agent factory; `npm test` makes no network call and loads no API key from the environment.
- Checkout FS tests: containment (`..`, `.git`, symlink/junction), list order, `maxDepth`, `excludes`, `limit`, glob, grep, read caps, read-only errors.
- Runner tests: exact `Agent.create` options (tools, `enableAgentRetries: false`, `settingSources: []`, explicit `apiKey`), key read per run, prompt joining, `outputSchema` rules, abort and deadline cancel, late-create cleanup, state dir cleanup, usage mapping, every row of both error tables.
- Plan 03-05 Task 3 is done (`scrubProcessEnv(process.env)` in `main.ts`); its test proves a real child process spawned without an `env` option does not see a scrubbed secret.
- Human checkpoint (08-03): Linux binaries present in the image, egress hosts recorded, model id confirmed with `Cursor.models.list`, a credentialed dry run on one route, containment probes (symlink, shell), home-directory growth recorded.

## Plans

- [x] [08-01](./08-01-PLAN.md) — read-only checkout `FileSystem`
- [x] [08-02](./08-02-PLAN.md) — `createCursorRunner`, error mapping, contract suite
- [ ] [08-03](./08-03-PLAN.md) — provider wiring, env scrub, docs, deployment-target verification (human)
