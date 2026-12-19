# Release

GitHub Actions versions this repository and publishes its two runtime images.
The package stays private: nothing is published to npm. Mira is still not a
job in a reviewed project's GitLab CI.

## What runs

| Workflow | When | What it does |
| --- | --- | --- |
| [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml) | Pull request and push to `main` | `typecheck`, `lint`, `test`, and a local build of both images (no push) |
| [`.github/workflows/release.yml`](../../.github/workflows/release.yml) | Push to `main` | [release-please](https://github.com/googleapis/release-please) opens or updates a release PR. Merging that PR tags `vX.Y.Z`, writes the GitHub release, and pushes both images |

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

One release publishes both targets from `deploy/Dockerfile`. Each image is
tagged with the version (without `v`) and the full commit SHA.

| Target | GHCR name |
| --- | --- |
| `core` | `ghcr.io/<owner>/<repo>/core` |
| `worker` | `ghcr.io/<owner>/<repo>/worker` |

For this GitHub repository that is:

```text
ghcr.io/koninmikhail/mira-gitlab-review-assistant/core:0.1.0
ghcr.io/koninmikhail/mira-gitlab-review-assistant/core:<sha>
ghcr.io/koninmikhail/mira-gitlab-review-assistant/worker:0.1.0
ghcr.io/koninmikhail/mira-gitlab-review-assistant/worker:<sha>
```

`GITHUB_TOKEN` pushes to GHCR. No extra token is required for the same
repository.

If both `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN` are set as Actions
secrets, the same tags are also pushed to `docker.io/<user>/mira-review-core`
and `docker.io/<user>/mira-review-worker`. Without those secrets, only GHCR
is used.

To push an existing tag again, run the Release workflow manually
(`workflow_dispatch`) and choose `core`, `worker`, or `all`.

## Run a published release

Leave the variables unset to keep building `mira-review-bot:core` and
`mira-review-bot:worker` on the server. To run a published pair, set both in
`deploy/.env`, log in to the registry, and start the stack. `scripts/app/up.sh`
pulls and does not rebuild when both are set.

```bash
# deploy/.env
MIRA_CORE_IMAGE=ghcr.io/koninmikhail/mira-gitlab-review-assistant/core:0.1.0
MIRA_WORKER_IMAGE=ghcr.io/koninmikhail/mira-gitlab-review-assistant/worker:0.1.0
```

```bash
echo "$GHCR_TOKEN" | docker login ghcr.io -u USERNAME --password-stdin
scripts/app/up.sh
```

Setting only one of the two variables fails the start script.

## Before the workflows can run

Actions run on GitHub `main`. A push to `main` is what opens or updates the
release-please pull request.
