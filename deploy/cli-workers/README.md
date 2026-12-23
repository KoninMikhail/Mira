# CLI worker images

Each directory is one Mira CLI worker image with a single agent CLI installed on
top of `deploy/Dockerfile` target `worker-api`. The process still speaks the
worker contract; `WORKER_ENGINE=cli` runs the command from the image harness.

| Image | CLI | Default model | Model key |
| --- | --- | --- | --- |
| `worker-cli-opencode` | OpenCode CLI | `opencode/deepseek-v4.1-flash-free` | not required |
| `worker-cli-claude` | Claude Code | `claude-sonnet-4-5` | `WORKER_LLM_API_KEY` → `ANTHROPIC_API_KEY` |
| `worker-cli-cursor` | Cursor Agent CLI | `grok-4.7` | `WORKER_LLM_API_KEY` → `CURSOR_API_KEY` |
| `worker-cli-codex` | Codex CLI | `gpt-5.5` | `WORKER_LLM_API_KEY` → `CODEX_API_KEY` |

The OpenCode image uses the free DeepSeek model that OpenCode serves without
an account. That listing is time-limited; bump `WORKER_MODELS` and the pack
when OpenCode retires it.

Mount a harness over `MIRA_HARNESS_DIR` (`/app/harness-cli`) to replace the
image pack. GitHub builds these images in CI and publishes them to GHCR on
release. See [docs/05-operations/release.md](../../docs/05-operations/release.md).
