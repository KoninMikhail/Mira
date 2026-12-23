# Harness

The harness tells a worker how to talk to each model: system prompts, prompt templates, review budget, retries, request parameters, and, for CLI agents, the command to run. It lives in the worker container. Core does not read it.

## Where it comes from

| Setting | Value |
| --- | --- |
| `MIRA_HARNESS_DIR` | Harness directory. Default: `harness/` in the worker's working directory (`/app/harness` in the image) |
| Loaded | Once at worker start. Edit, then restart the worker |
| Mounted directory | Replaces the built-in harness as a whole. Nothing is merged; copy `harness/` from the repository as a starting point |
| Invalid harness | The worker exits before it takes a command; the error starts with `harness: ` |

## Layout

```
harness/
  harness.yml              which pack serves which model
  default/                 a pack: any subdirectory not starting with "."
    pack.yml               optional settings
    system/review.md
    system/review-tools.md
    system/review-agent.md
    system/assistant.md
    system/assistant-tools.md
    prompts/review.md
    prompts/review-agent.md
    prompts/assistant.md
    home/                  optional; seed HOME for CLI engines
  deepseek/
    pack.yml               extends: default, only settings
```

## harness.yml

| Key | Required | Meaning |
| --- | --- | --- |
| `version` | yes | Must be `1` |
| `default` | yes | Pack for models that match no rule |
| `models` | no | Ordered list of `{ match, pack }`. The first rule whose `match` fits the command's model id wins |

`match` is the whole model id; `*` matches any run of characters (`gpt-4o*`, `claude-*`, `*`). Matching is case-sensitive.

```yaml
version: 1
default: default
models:
  - match: gpt-4o-mini
    pack: small
  - match: gpt-*
    pack: gpt
```

## Pack files

| File | Used for |
| --- | --- |
| `system/review.md` | System prompt of a review call |
| `system/review-tools.md` | Same, when the pack has MCP servers and the engine supports tools |
| `system/review-agent.md` | Optional. Required after inheritance when `review.mode` is `agent`. The built-in `default` pack ships it |
| `system/assistant.md` | System prompt of describe and reply calls |
| `system/assistant-tools.md` | Same, with tools |
| `prompts/review.md` | Review prompt template; the diff and repository rules are appended after it |
| `prompts/review-agent.md` | Optional. Required after inheritance when `review.mode` is `agent`. The built-in `default` pack ships it |
| `prompts/assistant.md` | Describe and reply prompt template |
| `prompts/intent.md` | Optional. Classify an addressed request using a bounded history and project examples. No diff, workspace or MCP tools in this call |

A file may come from the pack or from any pack it extends. Every pack must end up with all six, none empty. System files are trimmed.

### Placeholders

`{{name}}` in a template is replaced; an unknown name becomes an empty string.

| Placeholder | Templates | Value |
| --- | --- | --- |
| `mr.title` | review, assistant | MR title |
| `mr.description` | review, assistant | MR description |
| `mr.iid` | review, assistant | MR iid, as a decimal string |
| `mr.source_branch` | review, assistant | Source branch |
| `mr.target_branch` | review, assistant | Target branch |
| `mr.sha` | review, assistant | Head SHA |
| `mr.base_sha` | review, assistant | Diff base commit; present in the checkout |
| `changed_files` | review, assistant | One `- <path>` line per file. Bracket flags: `new`, `deleted`, `renamed from <old path>`, `binary`. `(none)` when the list is empty |
| `ignored_globs` | review, assistant | Ignored globs joined with `, ` |
| `ci.status` | review | CI status, or `unknown (CI was not read for this run)` when CI is absent |
| `ci.failures` | review | Absent CI: `(none)`. Status other than `red`: `(no failed required jobs)`. Status `red` with no job logs: `(required CI failed; job logs were not available)`. Otherwise `- <jobName> (<status>)`, plus a fenced excerpt when the job has one |
| `chat.kind` | assistant | `rewrite-description`, `thread`, or `root` |
| `chat.user_message` | assistant | User message for this call |
| `chat.thread` | assistant | `- **mira**` or `- **user (@<author>)**` blocks separated by a blank line. Empty thread: `(empty — first message in this conversation)`. Missing author: `unknown` |

### Conversation

For [natural requests](../04-architecture/triggers.md#natural-requests), the
routed model first returns a JSON intent and mode. Missing classifier prompts
or malformed decisions fall back to ordinary replies. A confirmed phrase can
skip this call without skipping the actual review, rewrite or code answer.

For `root` and `thread`, answer only the addressed question. Treat earlier
turns as context, not new requests. For a fix check, compare the specific
issue with the code at `mr.sha`, cite the short SHA and relevant code, or ask
for missing context. The original discussion line may have moved. A reply is
not a review, approval or thread resolution.

### MR description and review

The built-in `rewrite-description` prompt edits the existing description against
the diff. The ordered Markdown sections cover motivation, behavior changes, how
to verify, important details and related work. Omit empty sections. Include
reproducible steps with preconditions, actions and observable results only when
supported by the MR, code or tests. Suggested checks are not executed tests.
Retain author constraints, rationale, exclusions and project-specific fields.
See [publication safeguards](../04-architecture/triggers.md#description-rewrites).

Both review modes use the description as untrusted evidence of intent, including
acceptance criteria and proposed checks. A requirements finding needs a concrete
mismatch in the changed code, not a missing heading, unchecked box or a guess
about another chunk. These rules also apply to free-form descriptions.

## pack.yml

| Key | Default | Rule |
| --- | --- | --- |
| `extends` | — | Name of another pack to inherit from |
| `review.mode` | `chunked` | `chunked` or `agent`. `agent` makes one call per merge request, needs an engine with workspace access, and ignores `maxChunkTokens` and `estimate` |
| `review.maxChunkTokens` | `60000` | Diff budget per model call, 1 … 10 000 000. A larger diff is split |
| `review.estimate` | `bytes` | How diff size is counted: `bytes` or `tokenizer` |
| `review.attempts` | `2` | Model calls per diff unit when the reply is not valid review JSON, 1 … 5 |
| `repoRules.maxBytes` | `49152` | Bytes of `AGENTS.md` and `.cursor/rules` appended to the review prompt, 0 … 1 048 576. `0` turns it off |
| `engines` | any | Engines this pack works with, for example `[openai]`. A worker on another engine refuses commands routed here |
| `params` | `{}` | Engine options; see [Engines and params](#engines-and-params) |

## Inheritance

- Files: the nearest pack in the `extends` chain that has the file.
- `review`, `repoRules`, `params`: merged key by key from the root of the chain down; the child wins. In `params`, a key set to `null` is removed.
- `engines`, `home/`: the nearest pack that has them.
- `mcp`: the nearest pack that sets the key, as a whole list. See [MCP servers](#mcp-servers-mcp).
- At most 8 `extends` hops; cycles are errors.

## MCP servers (mcp)

```yaml
mcp:
  - name: tasks
    transport: stdio
    command: npx
    args: ["-y", "task-mcp"]
    env:
      TASK_TOKEN: ${MIRA_MCP_TASK_TOKEN}
    tools: ["get_card"]
  - name: docs
    transport: http
    url: https://example.com/mcp
    headers:
      Authorization: Bearer ${MIRA_MCP_DOCS_TOKEN}
```

| Field | Meaning |
| --- | --- |
| `name` | Letter, then up to 31 letters, digits, `_`, `-`. Prefixed onto each tool: `tasks__get_card` |
| `transport` | `stdio` or `http` (streamable HTTP) |
| `command`, `args` | stdio process. `args` defaults to `[]` |
| `env` | Extra environment for the child. The child does not receive `LLM_API_KEY` or `GITLAB_TOKEN` |
| `url`, `headers` | HTTP server |
| `tools` | Remote tool names to expose. Omitted means every tool the server lists. A name the server does not have fails startup |

The nearest pack in the `extends` chain that sets `mcp` wins as a whole list. `mcp: []` switches inherited servers off.

In `env` and `headers` values, `${MIRA_MCP_<NAME>}` is resolved at startup from `MIRA_MCP_<NAME>` or `MIRA_MCP_<NAME>_FILE`. Any other `${...}` is an error. The pack revision hashes the unresolved text, so the hash never contains a secret.

Only engines with worker tools (`openai`, `anthropic`) use this list. CLI and SDK agents configure MCP in the pack's `home/`.

The model may put MR text into tool arguments. Point this list only at servers you trust. GitLab comments are still published by the REST publisher, not by MCP.

### Removed environment variables

| Name | Replacement |
| --- | --- |
| `MIRA_MCP_CONFIG` | `mcp:` in a pack |

## Revision

Each resolved pack has a revision `<pack>@<sha8>`: a hash of its files (the six required files and the two optional agent files), settings including `review.mode`, `engines`, `params`, the `mcp` list (unresolved text), and the content of `home/`. Workers report it in every result (`harnessRevision`); core logs it as `review.harness`. It does not trigger a new review by itself.

## Engines and params

`WORKER_ENGINE` picks the engine. At start, the worker checks the default pack and every pack named in `models`: the default pack must support the engine, and each pack that supports it must have `params` the engine accepts.

| Engine | `params` |
| --- | --- |
| `openai` | Merged into the chat-completions request body (`temperature`, `max_tokens`, `reasoning_effort`, …). Reserved: `model`, `messages`, `tools`, `response_format`, `stream` |
| `anthropic` | Merged into the Messages request body; `max_tokens` defaults to 32000. Reserved: `model`, `messages`, `system`, `tools`, `output_config`, `stream` |
| `cursor`, `opencode` | None; a pack with `params` fails the start check |
| `cli` | See below |

### cli

| Key | Required | Meaning |
| --- | --- | --- |
| `command` | yes | Argv list, run without a shell. `{{model}}` in any item becomes the model id |
| `keyEnv` | no | Environment variable that receives `WORKER_LLM_API_KEY` |
| `env` | no | Extra environment variables (strings). `PATH` and `HOME` are set by the worker |
| `cwd` | no | `workspace` (default, the checkout) or `scratch` (an empty directory) |

The prompt (all messages joined by a blank line) goes to stdin; stdout is the answer. Every run gets a fresh `HOME`, copied from the pack's `home/` when present. The child environment is `PATH` (from the host), `HOME` (that directory), `LANG=C.UTF-8`, the pack `env`, and the key when `keyEnv` is set. On Windows, `SYSTEMROOT` is copied from the host when it is set; a pack `env` entry can override it. The run directory is deleted afterwards. The process is killed at the deadline (SIGTERM, then SIGKILL after 5 s); stdout over 4 MiB is an error. `WORKER_ENGINE=cli` may start without `WORKER_LLM_API_KEY`; a pack that sets `keyEnv` still needs that key when a command runs. Published images: [deploy/cli-workers](../../deploy/cli-workers/README.md). Example: [examples/cli-claude-code](../../examples/cli-claude-code/README.md).

## Built-in harness

| Pack | Models | Contents |
| --- | --- | --- |
| `default` | everything else | Review and assistant prompts, default settings |
| `deepseek` | `deepseek-flash`, `deepseek-v4-pro` | `extends: default`; `engines: [openai]`; thinking mode, `reasoning_effort: high`, `max_tokens: 65536` |

## Errors

All messages start with `harness: `. The text below is the part after that prefix. `<name>` is a pack name, `<i>` is a zero-based index, `<key>` is the offending key, and `<file>` is one of the six pack files.

### `src/worker/harness/manifest.ts`

| Message | Cause |
| --- | --- |
| `harness.yml must be a mapping` | `harness.yml` is not a mapping |
| `harness.yml: unknown key "<key>"` | A key other than `version`, `default`, or `models` |
| `harness.yml: version must be 1` | `version` is missing or not `1` |
| `harness.yml: default must be a pack name` | `default` is missing or not a pack name |
| `harness.yml: models must be a list` | `models` is present and not a list |
| `harness.yml: models[<i>] needs string match and pack` | A rule is not a mapping, or `match` / `pack` is not a non-empty string |
| `harness.yml: models[<i>]: unknown key "<key>"` | A rule has a key other than `match` or `pack` |
| `pack "<name>": pack.yml must be a mapping` | `pack.yml` is present and not a mapping |
| `pack "<name>": unknown key "<key>"` | A top-level key other than `extends`, `review`, `repoRules`, `engines`, `params`, or `mcp` |
| `pack "<name>": unknown key "review.<key>"` | Unknown key under `review` |
| `pack "<name>": unknown key "repoRules.<key>"` | Unknown key under `repoRules` |
| `pack "<name>": extends must be a pack name` | `extends` is not a pack name |
| `pack "<name>": engines must be a non-empty list of engine names` | `engines` is present and is not a non-empty list |
| `pack "<name>": engines: <json> is not an engine name` | An `engines` item is not a string matching `^[a-z][a-z0-9-]{0,31}$`. `<json>` is `JSON.stringify` of the item |
| `pack "<name>": params must be a mapping` | `params` is not a mapping |
| `pack "<name>": review must be a mapping` | `review` is not a mapping |
| `pack "<name>": review.maxChunkTokens must be an integer from 1 to 10000000` | `review.maxChunkTokens` is not an integer in that range |
| `pack "<name>": review.estimate must be bytes or tokenizer` | `review.estimate` is not `bytes` or `tokenizer` |
| `pack "<name>": review.attempts must be an integer from 1 to 5` | `review.attempts` is not an integer in that range |
| `pack "<name>": review.mode must be chunked or agent` | `review.mode` is not `chunked` or `agent` |
| `pack "<name>": repoRules must be a mapping` | `repoRules` is not a mapping |
| `pack "<name>": repoRules.maxBytes must be an integer from 0 to 1048576` | `repoRules.maxBytes` is not an integer in that range |

### `src/worker/harness/build-catalog.ts`

| Message | Cause |
| --- | --- |
| `pack "<name>": name must match ^[a-z0-9][a-z0-9._-]{0,62}$` | Directory name is not a pack name |
| `harness.yml: default pack "<name>" does not exist` | `default` names a directory that is not a pack |
| `harness.yml: models[<i>] points to missing pack "<name>"` | A rule names a missing pack |
| `pack "<name>": extends cycle <chain>` | `extends` cycle. `<chain>` is the names from `<name>` through the repeated name, joined with ` -> ` |
| `pack "<name>": extends chain is deeper than 8` | More than 8 `extends` hops |
| `pack "<name>": extends missing pack "<parent>"` | `extends` names a pack that is not loaded. `<name>` is the pack that declared it |
| `pack "<name>": missing <file> (not in the pack or its parents)` | A required file is absent after inheritance |
| `pack "<name>": <file> is empty` | A required file, or a present optional file, is empty after trim |
| `pack "<name>": review.mode agent needs system/review-agent.md and prompts/review-agent.md` | `review.mode` is `agent` and one of those files is missing after inheritance |
| `pack "<name>" is not loaded` | `forModel` resolved a pack name that is not in the catalog |

### `src/adapters/harness/fs/read-harness-tree.ts`

| Message | Cause |
| --- | --- |
| `harness.yml not found in <dir>` | `harness.yml` is absent. `<dir>` is the harness directory |
| `harness.yml: <yaml error message>` | `harness.yml` is not valid YAML. The suffix is the parser error message |
| `pack "<name>": pack.yml: <yaml error message>` | `pack.yml` is not valid YAML. The suffix is the parser error message |
| `pack "<name>": home must be a directory` | `home` exists and is not a directory |
| `pack "<name>": home/ is larger than 16 MiB` | Files under `home/` exceed 16 MiB |

### `src/worker/harness/check-engine.ts`

Startup checks the default pack and every pack named in `models`. A pack that does not list the worker's engine is skipped, except the default pack, which must support it. Param problems from the engine are prefixed with `params: `.

| Message | Cause |
| --- | --- |
| `default pack "<name>" does not support engine "<engine>"` | The default pack's `engines` list omits the worker engine |
| `pack "<name>": params are set, but engine "<engine>" takes none` | A routed pack that supports `cursor` or `opencode` has `params` |
| `pack "<name>": params: "<key>" is set by the worker` | `openai` or `anthropic` params set a reserved key (`model`, `messages`, `tools`, `response_format`, `stream` for `openai`; `model`, `messages`, `system`, `tools`, `output_config`, `stream` for `anthropic`) |
| `pack "<name>": params: unknown key "<key>"` | `cli` params include a key other than `command`, `keyEnv`, `env`, or `cwd` |
| `pack "<name>": params: command must be a non-empty list of strings` | `cli` `command` is missing, empty, or not a list of non-empty strings |
| `pack "<name>": params: keyEnv must be an environment variable name` | `cli` `keyEnv` is not a string matching `^[A-Z_][A-Z0-9_]*$` |
| `pack "<name>": params: env must map variable names to strings` | `cli` `env` is not a mapping of those names to strings |
| `pack "<name>": params: env.PATH is set by the worker` | `cli` `env` sets `PATH` |
| `pack "<name>": params: env.HOME is set by the worker` | `cli` `env` sets `HOME` |
| `pack "<name>": params: env.<keyEnv> clashes with keyEnv` | `cli` `env` sets the same name as `keyEnv` |
| `pack "<name>": params: cwd must be workspace or scratch` | `cli` `cwd` is not `workspace` or `scratch` |
| `pack "<name>": review.mode agent needs an engine with workspace access; engine "<engine>" has none` | `review.mode` is `agent` and the engine has no workspace access |
| `pack "<name>": mcp servers are set, but engine "<engine>" runs its own tools; configure them in the pack home/ instead` | The pack lists `mcp` servers and the engine has no worker tools |

### `src/worker/harness/mcp.ts`

`<i>` is the list index. The prefix `pack "<name>": ` is included below.

| Message | Cause |
| --- | --- |
| `pack "<name>": mcp must be a list` | `mcp` is not a list |
| `pack "<name>": mcp[<i>] must be a mapping` | A list item is not a mapping |
| `pack "<name>": mcp[<i>].name must be a letter followed by up to 31 letters, digits, "_" or "-"` | `name` is missing or does not match `^[A-Za-z][A-Za-z0-9_-]{0,31}$` |
| `pack "<name>": mcp[<i>].transport must be stdio or http` | `transport` is not `stdio` or `http` |
| `pack "<name>": mcp[<i>]: unknown key "<key>"` | A key is not allowed for the transport. stdio: `name`, `transport`, `command`, `args`, `env`, `tools`. http: `name`, `transport`, `url`, `headers`, `tools` |
| `pack "<name>": mcp[<i>].command must be a non-empty string` | `command` is missing or empty |
| `pack "<name>": mcp[<i>].args must be a list of strings` | `args` is not a list of strings |
| `pack "<name>": mcp[<i>].env must map variable names to strings` | `env` is not a mapping of `^[A-Za-z_][A-Za-z0-9_]*$` names to strings |
| `pack "<name>": mcp[<i>].url must be an http(s) URL` | `url` is not an `http:` or `https:` URL |
| `pack "<name>": mcp[<i>].headers must map names to strings` | `headers` is not a mapping of non-empty names to strings |
| `pack "<name>": mcp[<i>].tools must be a non-empty list of tool names` | `tools` is not a non-empty list of non-empty strings |
| `pack "<name>": mcp[<i>].<env\|headers>.<key>: "${X}" is not allowed; use ${MIRA_MCP_<NAME>}` | A `${X}` in an `env` or `headers` value where `X` does not match `^MIRA_MCP_[A-Z0-9_]+$` |
| `pack "<name>": mcp: duplicate server name "<name>"` | Two servers share a name |

### `src/entrypoints/worker/pack-tools.ts`

| Message | Cause |
| --- | --- |
| `pack "<pack>": mcp server "<server>": <NAME> or <NAME>_FILE is required` | A `${MIRA_MCP_<NAME>}` reference has neither `MIRA_MCP_<NAME>` nor `MIRA_MCP_<NAME>_FILE` set |

## See also

- [Customize the harness](../02-guides/customize-harness.md)
- [Worker contract](./worker-contract.md)
- [Environment](./environment.md)
