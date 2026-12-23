# Release

GitHub Actions versions this repository and publishes its runtime images.
The package stays private: nothing is published to npm. Mira is still not a
job in a reviewed project's GitLab CI.

## What runs

| Workflow | When | What it does |
| --- | --- | --- |
| [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml) | Pull request and push to `main` | `typecheck`, `lint`, `test`, and a local build of `core`, `worker-api`, and the four CLI worker images (no push) |
| [`.github/workflows/release.yml`](../../.github/workflows/release.yml) | Push to `main` | [release-please](https://github.com/googleapis/release-please) opens or updates a release PR. Merging that PR tags `vX.Y.Z`, writes the GitHub release, and pushes the runtime images |

On a release-please pull request, CI checks that `package.json` and
`package-lock.json` carry the same version.

Dependabot opens weekly pull requests for GitHub Actions and monthly pull
requests for npm.

## Version

`release-please-config.json` uses the `node` strategy. It updates
`package.json`, `package-lock.json`, and `CHANGELOG.md`. The manifest
(`.release-please-manifest.json`) is the last released version. It is `0.0.0`
until the first release.

The repository history starts at the migrated tree. After the first release:

| Commits since the last release | Next version |
| --- | --- |
| `feat` | minor (`0.0.0` → `0.1.0`, then `0.2.0`) |
| `fix` | patch (`0.0.1` while still on `0.x`) |
| `feat!` or `BREAKING CHANGE:` | major |

`docs`, `ci`, `chore`, `test`, and `style` do not cut a release by themselves.
Commits that only touch `docs/`, `.github/`, `.cursor/`, `.planning/`,
`graphify-out/`, `scripts/`, `tasks/`, or `agent-transcripts/` do not count.

The tag is `vX.Y.Z` (no component prefix). There is no `latest` tag.

## Images

One release publishes both targets from `deploy/Dockerfile` and the four CLI
workers from `deploy/cli-workers/`. Each image is tagged with the version
(without `v`) and the full commit SHA. See [ADR 003](../04-architecture/adr/003-worker-api-and-cli-images.md).

| Target | GHCR name |
| --- | --- |
| `core` | `ghcr.io/<owner>/<repo>/core` |
| `worker-api` | `ghcr.io/<owner>/<repo>/worker-api` |
| OpenCode CLI worker | `ghcr.io/<owner>/<repo>/worker-cli-opencode` |
| Claude Code CLI worker | `ghcr.io/<owner>/<repo>/worker-cli-claude` |
| Cursor Agent CLI worker | `ghcr.io/<owner>/<repo>/worker-cli-cursor` |
| Codex CLI worker | `ghcr.io/<owner>/<repo>/worker-cli-codex` |

For this GitHub repository that is:

```text
ghcr.io/koninmikhail/mira-gitlab-review-assistant/core:0.1.0
ghcr.io/koninmikhail/mira-gitlab-review-assistant/core:<sha>
ghcr.io/koninmikhail/mira-gitlab-review-assistant/worker-api:0.1.0
ghcr.io/koninmikhail/mira-gitlab-review-assistant/worker-api:<sha>
ghcr.io/koninmikhail/mira-gitlab-review-assistant/worker-cli-opencode:0.1.0
ghcr.io/koninmikhail/mira-gitlab-review-assistant/worker-cli-claude:0.1.0
ghcr.io/koninmikhail/mira-gitlab-review-assistant/worker-cli-cursor:0.1.0
ghcr.io/koninmikhail/mira-gitlab-review-assistant/worker-cli-codex:0.1.0
```

`GITHUB_TOKEN` pushes to GHCR. No extra token is required for the same
repository.

If both `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN` are set as Actions
secrets, the same tags are also pushed to `docker.io/<user>/mira-review-core`,
`docker.io/<user>/mira-review-worker-api`, and
`docker.io/<user>/mira-review-worker-<cli>`. Without those secrets, only GHCR
is used.

To push an existing tag again, run the Release workflow manually
(`workflow_dispatch`) and choose `core`, `worker-api`, `cli`, or `all`.
Choosing `worker-api` also republishes the four CLI images, because they are
built from that worker image.

## Run a published release

Leave the variables unset to keep building `mira-review-bot:core` and
`mira-review-bot:worker-api` on the server. To run a published pair, set both in
`deploy/.env`, log in to the registry, and start the stack. `scripts/app/up.sh`
pulls and does not rebuild when both are set.

```bash
# deploy/.env
MIRA_CORE_IMAGE=ghcr.io/koninmikhail/mira-gitlab-review-assistant/core:0.1.0
MIRA_WORKER_IMAGE=ghcr.io/koninmikhail/mira-gitlab-review-assistant/worker-api:0.1.0
```

```bash
echo "$GHCR_TOKEN" | docker login ghcr.io -u USERNAME --password-stdin
scripts/app/up.sh
```

Setting only one of the two variables fails the start script.

## Before the workflows can run

Actions run on GitHub `main`. A push to `main` is what opens or updates the
release-please pull request.
