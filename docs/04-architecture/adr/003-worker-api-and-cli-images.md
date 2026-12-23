# 003. Name the API worker image and build CLI images on it

- Status: Accepted
- Date: 2026-12
- Supersedes: [002](./002-cli-worker-images.md) (target and image names only)

## Scope

Names of the model worker image and of the CLI worker images, and the base
target each CLI image is built from.

## Context

The `worker` target runs model calls through HTTP SDKs. Its name does not say
so, and the CLI images (`worker-opencode`, `worker-claude`, `worker-cursor`,
`worker-codex`) do not say that they are CLI images either. Operators reading
an image list cannot tell the two approaches apart.

## Decision

- The Dockerfile target `worker` is renamed `worker-api`. It is the API worker
  image: model calls go through HTTP SDKs.
- The four CLI images are renamed `worker-cli-opencode`, `worker-cli-claude`,
  `worker-cli-cursor`, and `worker-cli-codex`. Each is `FROM` `worker-api`.
- The published names follow the targets: GHCR `…/worker-api` and
  `…/worker-cli-<cli>`; Docker Hub `mira-review-worker-api` and
  `mira-review-worker-cli-<cli>`.
- The release choice `worker` becomes `worker-api`. `cli` still publishes the
  four CLI images, and it rebuilds them from the local `worker-api` image.

Everything else in ADR 002 stays: one image per CLI, the default OpenCode
model, and `WORKER_ENGINE=cli` starting without a key when the pack has no
`keyEnv`.

## Alternatives

| Option | Why not |
| --- | --- |
| Keep `worker` and add a comment | Image names are what operators read; a comment does not show in the list |
| `worker-sdk` instead of `worker-api` | "API" matches how the other approach is described (CLI vs API) |

## Consequences

- Operators who pinned `MIRA_WORKER_IMAGE` to `…/worker:<version>` or to a
  `worker-<cli>` image must change the name on the next release. The old
  `worker` and `worker-<cli>` images stay in GHCR for older versions.
- The local tag `mira-review-bot:worker` becomes `mira-review-bot:worker-api`.
  Scripts and compose files use the new tag.
- Packages named `worker` in GHCR stop receiving new tags after the first
  release with this change.

## References

- [002-cli-worker-images.md](./002-cli-worker-images.md)
- [deploy/cli-workers/README.md](../../../deploy/cli-workers/README.md)
- [release.md](../../05-operations/release.md)
