# Customize the harness

How to change prompts and model settings for a worker. Format details: [harness reference](../03-reference/harness.md).

## 1. Start from the built-in harness

```bash
mkdir -p /opt/mira
cp -r harness /opt/mira/harness      # from a checkout of this repository
```

Mount it into the worker and point `MIRA_HARNESS_DIR` at it:

```yaml
worker:
  environment:
    MIRA_HARNESS_DIR: /data/harness
  volumes:
    - /opt/mira/harness:/data/harness:ro
```

Restart the worker. The log line `harness.loaded` lists the packs, their revisions, and which pack each allowed model (`WORKER_MODELS`) gets.

## 2. Give one model its own prompt

```
harness/
  harness.yml
  default/...
  strict-gpt/
    pack.yml
    prompts/review.md
```

`strict-gpt/pack.yml`:

```yaml
extends: default
review:
  maxChunkTokens: 30000
  attempts: 3
```

`harness.yml`:

```yaml
version: 1
default: default
models:
  - match: gpt-4o*
    pack: strict-gpt
```

Only commands whose model matches `gpt-4o*` use the new prompt and budget. Files you do not copy into `strict-gpt/` come from `default/`.

## Review in agent mode

Use it on agent engines (`cli`, `cursor`, `opencode`): the model can read the checkout, so the worker does not paste the diff.

```yaml
extends: default
engines: [cli]
review:
  mode: agent
```

The agent sees the base and head commits and the file list, not the diff. A complete example: [examples/cli-claude-code](../../examples/cli-claude-code/README.md).

## Give an HTTP model MCP tools

```yaml
extends: default
engines: [openai]
mcp:
  - name: tasks
    transport: stdio
    command: npx
    args: ["-y", "task-mcp"]
    env:
      TASK_TOKEN: ${MIRA_MCP_TASK_TOKEN}
    tools: ["get_card"]
```

Pass the secret as `MIRA_MCP_TASK_TOKEN_FILE` (a Docker secret). The worker reads `MIRA_MCP_TASK_TOKEN` or that file at startup. CLI agents do not use this list; put their MCP config in the pack's `home/`.

## 3. Pass request parameters

```yaml
extends: default
engines: [openai]
params:
  temperature: 0.1
  max_tokens: 8000
```

`params` go into the request body. A worker on an engine that does not take them (`cursor`, `opencode`) refuses to start while this pack is routed.

## 4. Add stack advice

Stack profiles were removed. Put advice into the prompt of the pack that serves the model, or into the repository's own `AGENTS.md` / `.cursor/rules`, which the review prompt includes (`repoRules.maxBytes`).

## 5. Run a CLI agent as the worker

Build an image `FROM` the worker image with the CLI installed, ship a harness whose packs use `engines: [cli]`, and set `WORKER_ENGINE=cli`. Published images, one CLI each: [deploy/cli-workers](../../deploy/cli-workers/README.md). A complete example: [examples/cli-claude-code](../../examples/cli-claude-code/README.md). `WORKER_ENGINE=cli` starts without `WORKER_LLM_API_KEY` when the pack omits `keyEnv`.

## 6. Write your own worker

Any process that speaks the [worker contract](../03-reference/worker-contract.md) can serve a route. It owns its prompts; core only sends the task and reads the result. Report your own prompt identity in `harnessRevision`.

## Upgrading from schema v1

Releases with harness support change the worker contract to schema v2 and remove old settings. Core and workers must run the same release.

1. Stop core (api and orchestrator), so no new commands are sent.
2. Wait until the worker command queues are empty, then stop the workers.
3. Update the configuration:

   | Old | New |
   | --- | --- |
   | `WORKER_PROVIDER` | `WORKER_ENGINE` |
   | `WORKER_OPENAI_PROFILE=deepseek` | built-in `deepseek` pack (automatic for `deepseek-flash`, `deepseek-v4-pro`) |
   | `WORKER_PROMPTS_DIR`, `prompts/` | a mounted harness, `MIRA_HARNESS_DIR` |
   | `MIRA_PROFILES_DIR`, `profiles/`, policy `profile` | prompt text in a pack |
   | policy `context_budget` | `review.maxChunkTokens` / `review.estimate` in a pack |
   | operator MCP `read_harness`, `write_harness` | edit the mounted harness, restart the worker |
   | `MIRA_MCP_CONFIG` | move the servers under `mcp:` in the pack(s) that need them; replace literal secrets with `${MIRA_MCP_*}` |

   Removed settings stop the process with a message that names them.
4. Deploy core and worker images of the same release and start them.

Head SHAs reviewed before the upgrade are reviewed once more on their next event, because the review key version changed to `review.v5`.
