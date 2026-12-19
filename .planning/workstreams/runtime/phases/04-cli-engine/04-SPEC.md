# Phase 4 spec: generic CLI engine

**Requirements:** CLI-01 … CLI-04, DOC-01. **Depends on:** Phase 3 done.

## Goal

`WORKER_ENGINE=cli` runs any command-line agent that reads a prompt on stdin and writes the answer to stdout. The command, its environment, and a seed `HOME` come from the harness pack. One adapter serves every CLI; the repository ships one worked example (Claude Code).

## Decisions taken in this spec

1. **No shell.** `params.command` is an argv list spawned with `shell: false`. `{{model}}` in any argv item becomes the command's model id.
2. **Prompt on stdin, answer on stdout.** The worker writes every message's content, joined with a blank line (`\n\n`), to stdin and closes it. Stdout is the model text; the review handler parses it like any other engine's text.
3. **Clean room per run.** A run gets `<WORKSPACE_ROOT>/cli-runs/<random>/` with `home/` (copied from the pack's `home/` directory, or empty) and `work/` (empty). The directory is removed after the run, also on failure.
4. **Allowlisted environment.** The child gets `PATH` (from the worker), `HOME` (the run's `home/`), `LANG=C.UTF-8`, `SYSTEMROOT` on Windows only (Node needs it there), then `params.env`, then the model key under `params.keyEnv` when set. Nothing else from the worker's environment reaches the child.
5. **cwd.** `params.cwd: workspace` (default) runs in the checkout; `scratch` runs in the empty `work/`. With no checkout available, `work/` is used.
6. **Limits.** Deadline or abort: `SIGTERM`, then `SIGKILL` 5 s later. Stdout over 4 MiB: kill, `output` error. Non-zero exit: `internal` error with the last 4000 characters of stderr, secrets redacted.
7. **Trust.** The harness is operator configuration. A pack can run any binary in the image; that is the point. The docs (Phase 5) say so.
8. **Capabilities.** `{ workspace: true, jsonSchema: false, tools: false }`. Worker MCP tools are not passed to CLIs; a CLI brings its own tools.

## Interfaces

### Harness additions

| Where | Change |
| --- | --- |
| `RawPack` (`src/worker/ports/harness.ts`) | `home?: { dir: string; digest: string }` — absolute path of `<pack>/home` and its content digest |
| `HarnessPack` | `homeDir?: string` — inherited from the nearest pack in the chain that has `home/` |
| `PackContent` (`revision.ts`) | `home: string \| undefined` (the digest); hashed as `home: content.home ?? null` |
| `build-catalog.ts` | take `home` from the nearest pack with one; set `homeDir` and the digest |
| `read-harness-tree.ts` | when `<pack>/home` is a directory: `digest = sha256(JSON.stringify(entries))` where `entries` is `[relativePath, sha256(fileBytes)]` for every regular file under it, `relativePath` with `/` separators, sorted; total size over 16 MiB → `HarnessError('pack "<name>": home/ is larger than 16 MiB')` |
| `testHarnessPack` overrides | `homeDir?: string` |

### LLM port

`LlmTask.homeDir?: string`. Handlers (`reviewUnit`, `assistant-prompt.ts`) set it when `ctx.harness.homeDir` is present.

### Adapter `src/adapters/llm/cli/`

```ts
export interface CliRunnerOptions {
  apiKey: SecretSource;
  /** Parent of per-run directories. Created when missing. */
  scratchRoot: string;
  /** Source of PATH and SYSTEMROOT for the child. */
  hostEnv: NodeJS.ProcessEnv;
}
export function createCliRunner(options: CliRunnerOptions): LlmRunner; // name 'cli', version '1'
export interface CliParams { command: string[]; keyEnv?: string; env: Record<string, string>; cwd: 'workspace' | 'scratch'; }
export function parseCliParams(params: Readonly<Record<string, unknown>>): CliParams | string; // string = problem
export const CLI_OUTPUT_MAX = 4 * 1024 * 1024;
export const CLI_KILL_GRACE_MS = 5_000;
export const CLI_STDERR_TAIL = 4_000;
```

`validateParams(params)` returns the problem string from `parseCliParams`, or `undefined`.

Param problems (exact; the first one found wins, checked in this order):

| Case | Problem |
| --- | --- |
| key other than `command`, `keyEnv`, `env`, `cwd` | `unknown key "<key>"` |
| `command` missing, not a list, empty, or with a non-string / empty item | `command must be a non-empty list of strings` |
| `keyEnv` not matching `^[A-Z_][A-Z0-9_]*$` | `keyEnv must be an environment variable name` |
| `env` not a mapping, a name not matching the pattern above, or a non-string value | `env must map variable names to strings` |
| `env` sets `PATH` or `HOME` | `env.<NAME> is set by the worker` |
| `env` sets the same name as `keyEnv` | `env.<NAME> clashes with keyEnv` |
| `cwd` other than `workspace` / `scratch` | `cwd must be workspace or scratch` |

Run errors (`LlmError`):

| Case | Code | Message |
| --- | --- | --- |
| aborted before start | `aborted` | `request aborted before start` |
| params invalid at run time | `internal` | `cli params: <problem>` |
| spawn `ENOENT` | `internal` | `CLI command not found: <argv[0]>` |
| deadline reached | `timeout` | `CLI run passed the deadline` |
| aborted while running | `aborted` | `CLI run aborted` |
| stdout over the cap | `output` | `CLI output exceeds 4 MiB` |
| non-zero exit or killed by a signal | `internal` | `CLI exited with <code N \| signal S>: <stderr tail>` (tail redacted with the key) |

### Config and wiring

- `WorkerEngine` adds `'cli'`; the `WORKER_ENGINE` message lists `openai, anthropic, cursor, opencode, cli`.
- `ENGINE_FACTORIES.cli = (config, env) => createCliRunner({ apiKey: secretFromEnv(config.llmKeyEnv, env), scratchRoot: path.join(config.workspaceRoot, 'cli-runs'), hostEnv: env ?? process.env })`.
- `WORKER_LLM_API_KEY` stays required (REQUIREMENTS "Future" relaxes it). A CLI that does not need it ignores it unless `keyEnv` is set.

### Example `examples/cli-claude-code/`

```
examples/cli-claude-code/
  README.md            how to build and run; flags marked unverified
  Dockerfile           FROM the worker image + Claude Code CLI
  harness/harness.yml  default: claude-code
  harness/default/     copy of the built-in default pack files (system/, prompts/, pack.yml)
  harness/claude-code/pack.yml
  harness/claude-code/home/.claude/settings.json
```

## Out of scope

- Streaming CLI output, structured JSON output parsing, token usage from CLIs.
- Passing worker MCP tools to CLIs.

## Acceptance

- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` exit 0.
- Tests run a fake CLI (`src/adapters/llm/cli/testdata/fake-cli.mjs`, started with `process.execPath`) for: echo of model/cwd/HOME/stdin, env allowlist, key under `keyEnv`, `home/` seed, non-zero exit with redacted stderr, deadline kill, output cap, missing binary, run dir removed.
- One test runs a review command end to end through `executeCommand` with the CLI runner and the fake CLI.
- The decision record was removed when the ADR log was cleared on 2026-12-19.

## Plans

- [x] [04-01](./04-01-PLAN.md) — pack `home/`, `LlmTask.homeDir`, the `cli` adapter, `WORKER_ENGINE=cli`
- [x] [04-02](./04-02-PLAN.md) — Claude Code example and
