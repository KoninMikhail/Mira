# 002. One published image per agent CLI

- Status: Superseded by [003](./003-worker-api-and-cli-images.md) (target and image names only)
- Date: 2026-12

## Scope

How Mira ships workers that review through an installed agent CLI, and which
model key those workers require at startup.

## Context

The generic `cli` engine runs a pack command with the prompt on stdin. Operators
need ready images with one CLI each, a harness they can replace by mount, and a
default that can review without a paid model key. Putting every CLI into one
image would mix tools, keys, and failure modes.

## Decision

GitHub builds and publishes four worker images, each `FROM` the `worker` target
with one CLI: `worker-opencode`, `worker-claude`, `worker-cursor`, and
`worker-codex`. The default published CLI worker is OpenCode on
`opencode/deepseek-v4.1-flash-free`. `WORKER_ENGINE=cli` starts without
`WORKER_LLM_API_KEY` when the pack omits `keyEnv`. Packs that set `keyEnv` still
receive the key from `WORKER_LLM_API_KEY` at run time. Prod compose keeps the
SDK `worker` image as the default.

## Alternatives

| Option | Why not |
| --- | --- |
| One image with every CLI | Larger attack surface; one broken CLI install blocks the rest |
| OpenCode SDK worker (`WORKER_ENGINE=opencode`) | Free DeepSeek chat models run only inside the OpenCode CLI |
| Keep requiring `WORKER_LLM_API_KEY` for every engine | The free OpenCode pack has no `keyEnv` and would fail startup |

## Consequences

- CI builds the four CLI images; a release pushes them to GHCR next to `core` and `worker`.
- Operators mount `MIRA_HARNESS_DIR` to replace the image harness.
- CLI flags and free-model ids are pinned in each image and must be bumped with the CLI.

## References

- [deploy/cli-workers/README.md](../../../deploy/cli-workers/README.md)
- [release.md](../../05-operations/release.md)
- [harness.md](../../03-reference/harness.md)
