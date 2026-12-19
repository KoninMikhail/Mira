# Mira Review Bot

Autonomous code review for Merge Requests on self-hosted GitLab. It reads the
MR diff and CI, then publishes findings back to the MR.

## Quick start

```bash
git clone https://github.com/KoninMikhail/mira-gitlab-review-assistant.git
cd mira-gitlab-review-assistant
npm ci
cp .env.example .env
npm test
```

Fill in `GITLAB_BASE_URL` and `GITLAB_TOKEN`, then run a role with
`ROLE=api npm run start:ts`. The local stack is
`docker compose -f deploy/docker-compose.dev.yml up --build`.

## Where next

| Topic | Where |
| --- | --- |
| First run | [docs/00-onboarding](docs/00-onboarding/README.md) |
| Documentation | [docs/README.md](docs/README.md) |
| Agents | [AGENTS.md](AGENTS.md) |
| Deploy and release | [docs/05-operations/release.md](docs/05-operations/release.md) |
| Customize prompts and the model | [docs/02-guides/customize-harness.md](docs/02-guides/customize-harness.md) |

## Repository structure

```text
src/        application (core, adapters, worker, entrypoints)
deploy/     Docker images and Compose
docs/       documentation
scripts/    server setup and operations
.github/    CI and release
```

## Contributing

Commits follow Conventional Commits. A `feat` or `fix` on `main` is what cuts
the next release. Image tags and the publish path are in
[docs/05-operations/release.md](docs/05-operations/release.md).
