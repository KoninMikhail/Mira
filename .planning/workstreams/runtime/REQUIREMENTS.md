# Requirements: v1.0 model-harness

**Core value:** an operator tunes how each model reviews (system strings, prompts, budget, retries, request params, even a whole CLI agent) by mounting a directory into the worker container. Core does not know models, prompts, or engines. New engines and new worker kinds plug in without touching core.

**Context:** today the model "harness" is spread over five places: worker env (`WORKER_PROVIDER`, `WORKER_OPENAI_PROFILE`), TypeScript constants (`src/worker/shared/system-prompts.ts`), files baked into both images (`prompts/`, `profiles/`), the review handler (fixed 2 attempts), and the policy file (`context_budget`, `profile`). Core and the worker each read their own copy of prompts and profiles; core folds them into the idempotency key and only warns when the worker used different ones. Operator MCP edits core's copy, which never reaches the worker.

**Constraints:** Mira is an open source tool with many deployment shapes. A plain install must work with zero harness configuration. Breaking changes are allowed (env, wire contract, policy keys) when the error message says what to do. Core and worker images are released together.

## Requirements

| ID | Acceptance criterion | Phase |
| --- | --- | --- |
| HAR-01 | The worker loads one harness directory at startup from `MIRA_HARNESS_DIR` (default: the built-in `harness/` next to `dist/`). An invalid harness stops the worker before it consumes a command, with an error starting `harness: ` that names the file and the problem. | 1 |
| HAR-02 | `harness.yml` maps model ids to packs with an ordered `models` list of `{ match, pack }`; `*` in `match` matches any run of characters; the first match wins; no match falls back to `default`. | 1 |
| HAR-03 | A pack may `extends` another pack. Settings are inherited key by key, files file by file. A missing parent, a cycle, or a chain deeper than 8 is a startup error. | 1 |
| HAR-04 | A pack controls: the four system strings (review, review with tools, assistant, assistant with tools), the review and assistant prompt templates, `review.maxChunkTokens`, `review.estimate`, `review.attempts`, and `repoRules.maxBytes` (0 turns the repository rules tail off). | 1 |
| HAR-05 | Every worker result carries the revision of the pack it used, `<pack>@<sha8>`. Changing any file or setting of a resolved pack changes its revision. | 1 |
| HAR-06 | The worker image ships a built-in harness that reproduces today's behavior (minus stack profiles). A mounted harness directory replaces it as a whole; the two are not merged. | 1 |
| HAR-07 | Stack profiles are gone: no `profiles/` directory, no `{{profile_guidance}}`, no `profile` in policy, contract, operator MCP, or images. Stack advice, if wanted, goes into a pack's prompt. | 1, 2 |
| CON-01 | Worker wire contract `schemaVersion` is `2`. The policy snapshot has no `profile` and no `contextBudget`. The result field `promptRevision` is renamed `harnessRevision`. A version-1 message is rejected as `unsupported-version`. | 2 |
| CON-02 | Core reads no prompt, profile, or harness file. The review key's `promptVersion` is the constant `review.v5` plus the existing CI suffix. The core image does not copy `prompts/` or `profiles/`. | 2 |
| CON-03 | Core logs `review.harness` (info) with `command_id`, `model`, `harness_revision` for each published review. The `worker.prompt_revision_mismatch` warning is removed. | 2 |
| CON-04 | A policy file with `profile`, `context_budget`, or `contextBudget` under `defaults` or a project fails at load with an error that names the key and points to the harness. | 2 |
| CON-05 | Operator MCP no longer reads or writes harness files (`read_harness` and `write_harness` are removed). Policy tools keep working. | 2 |
| ENG-01 | `WORKER_ENGINE` selects the engine through one factory map. `WORKER_PROVIDER` and `WORKER_OPENAI_PROFILE` stop the worker with a rename / removal message. | 3 |
| ENG-02 | A pack may declare `engines` (the engines it supports) and `params` (engine options). For `openai` and `anthropic`, `params` are merged into the request body; keys the worker sets itself cannot be overridden. An engine that accepts no params rejects, at startup, any applicable pack that sets them. | 3 |
| ENG-03 | A command whose pack does not support the worker's engine fails with `invalid-command` / `model` and no model call. | 3 |
| ENG-04 | The `deepseek` OpenAI profile is replaced by a built-in `deepseek` pack. A `finish_reason: length` reply is always a `truncated` error. | 3 |
| CLI-01 | Engine `cli` runs any command-line agent described by pack `params`: `command` argv (no shell), prompt on stdin, answer on stdout, `{{model}}` replaced in argv. | 4 |
| CLI-02 | Each CLI run gets a fresh `HOME` seeded from the pack's `home/` directory, a minimal environment (PATH, HOME, LANG, `params.env`, and the model key only under `params.keyEnv`), and the checkout or an empty scratch directory as cwd. The run directory is removed afterwards. | 4 |
| CLI-03 | A CLI run is killed at the deadline or on abort (SIGTERM, then SIGKILL after 5 s). Output over 4 MiB is an error. A non-zero exit returns a redacted stderr tail. | 4 |
| CLI-04 | The repository has a worked example: a worker image with Claude Code and a pack for it. Flags are marked as unverified for other CLI versions. | 4 |
| DOC-01 | The harness lives in the worker; core is harness-agnostic. One generic CLI engine instead of one adapter per CLI. | 1, 4 |
| AGT-01 | `pack.yml` `review.mode` is `chunked` (default, today's behavior) or `agent`. A pack in agent mode must have `system/review-agent.md` and `prompts/review-agent.md` after inheritance; the built-in `default` pack ships both. | 6 |
| AGT-02 | In agent mode a review is one model call for the whole MR: ignored and binary files are dropped first, the prompt carries the base and head commits (`{{mr.base_sha}}`, `{{mr.sha}}`) and the file list but no diff, and the reply is retried and validated like a chunked unit. | 6 |
| AGT-03 | At startup every routed pack is checked against the engine's capabilities: `review.mode: agent` needs `workspace`. A mismatch stops the worker with an error naming the pack. | 6 |
| MCP-01 | `pack.yml` `mcp` lists MCP servers (today's fields). The nearest pack in the `extends` chain that sets `mcp` wins; `mcp: []` switches inherited servers off. The revision covers the list. | 6 |
| MCP-02 | `${MIRA_MCP_<NAME>}` in `env` / `headers` values is resolved at startup from `MIRA_MCP_<NAME>` or `MIRA_MCP_<NAME>_FILE`; any other reference is a harness error. A routed pack with servers on an engine without worker tools stops startup and points to `home/`. | 6 |
| MCP-03 | The worker opens each routed pack's servers once at startup and gives every command the catalog of its own pack. `MIRA_MCP_CONFIG` stops the worker with a removal message. | 6 |
| DOC-03 | Packs choose strategy and tools; one worker checks them against engine capabilities. `harness.md`, the harness guide, environment, security, observability, and the memory bank describe agent mode and pack MCP; `mcp-config.md` is deleted. | 6 |
| DOC-02 | `docs/03-reference/harness.md` (format), `docs/02-guides/customize-harness.md` (mount, add a model, run a CLI worker), `worker-contract.md` v2 (write your own worker), environment, policy, deployment, security, and the memory bank match the code. `review-profiles.md` is deleted. | 5 |

## Definition of Done

- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` exit 0 after every plan.
- Harness resolution is a pure module (`src/worker/harness/`) with unit tests; only `src/adapters/harness/fs/` touches the filesystem and YAML.
- `rg -n -i "profile_guidance|profilesDir|MIRA_PROFILES_DIR|WORKER_PROMPTS_DIR|promptRevision" src deploy` → at the end of Phase 2, matches only the removed-env error messages in `src/config/worker.ts` and their tests.
- A worker started with no harness settings reviews exactly as before, except that no stack profile text is in the prompt.

## Future

- Report the worker's harness revision to core (heartbeat or registry) so a harness edit can trigger re-review automatically.
- Agent mode for `describe` / `reply`, and passing worker MCP servers into CLI or SDK agents.
- Make `WORKER_LLM_API_KEY` optional for `cli` workers that log in by other means.
- Rename `PolicyHarnessEditor` / `FilePolicyHarnessEditor` to `PolicyEditor` / `FilePolicyEditor` now that they no longer edit a harness.
- Move `decomposition` out of the policy file if it ever gets a second mode.

## Out of scope

- Hot reload of the harness. A change needs a worker restart.
- Executable plugins loaded by the worker process itself. CLI agents run as child processes; their own hooks are their business.
- Any change to the queue topology, routes, the GitLab adapters, or the publisher.
- Merging a mounted harness with the built-in one.
