# Worker with Claude Code

A Mira worker that runs [Claude Code](https://docs.anthropic.com/en/docs/claude-code) in print mode through the generic `cli` engine.

> The CLI flags and `settings.json` keys here were written for one Claude Code version and are not verified for others. Check `claude --help` and adjust `harness/claude-code/` before production use.

## Build

From the repository root:

```bash
docker build -f examples/cli-claude-code/Dockerfile \
  --build-arg WORKER_IMAGE=ghcr.io/<owner>/<repo>/worker-api:<version> \
  -t mira-worker-claude-code .
```

## Run

Use the image in place of the worker image. Set the usual worker variables plus:

| Variable | Value |
| --- | --- |
| `WORKER_ENGINE` | `cli` (set in the image) |
| `MIRA_HARNESS_DIR` | `/app/harness-claude-code` (set in the image) |
| `WORKER_LLM_API_KEY` | Anthropic API key; the pack passes it as `ANTHROPIC_API_KEY` |
| `WORKER_MODELS` | Claude model ids this worker accepts, for example `claude-sonnet-4-5` |

## How it works

- `harness/harness.yml` sends every model to the `claude-code` pack.
- `harness/claude-code/pack.yml` runs `claude -p` with the prompt on stdin, inside the checkout.
- `harness/claude-code/home/` is copied into a fresh `HOME` for every run, so CLI state never leaks between reviews.
- Prompts come from `harness/default/`, a copy of the built-in pack. Edit them freely.

The `claude-code` pack sets `review.mode: agent`: Mira makes one call per merge request and Claude Code reads the change from the checkout with `git diff`. Claude Code's own MCP servers go into `harness/claude-code/home/` (for example `.claude.json`); the worker's `mcp:` list does not apply to CLI engines.

Format reference: [docs/03-reference/harness.md](../../docs/03-reference/harness.md).
