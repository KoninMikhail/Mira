---
name: commit-messages
description: >-
  Writes and makes commits in Mira: Conventional Commits in English with the scopes used in this
  repository, explicit staging, and multi-line messages on Windows. Use whenever you commit, as
  required by .cursor/rules/auto-commit.mdc.
---

# Commit messages

When to commit: `.cursor/rules/auto-commit.mdc`. This skill is the source for how a commit is
written and made. If the rule and this skill disagree, follow this skill.

## Format

```text
type(scope): subject

Body: what changed and why, wrapped at ~72 columns.
Lists are fine for several related points.

BREAKING CHANGE: <only when operators or the other process must act>
```

- **English** only, even when older subjects in `git log` are Russian.
- **type:** `feat` | `fix` | `docs` | `style` | `refactor` | `perf` | `test` | `build` | `ci` |
  `chore` | `revert`.
- **subject:** imperative, lowercase start, no trailing period, header ≤ 100 characters.
- **breaking:** `type(scope)!:` plus a `BREAKING CHANGE:` footer. Used here for contract schema
  bumps, removed env vars or policy fields, removed operator tools.
- **body:** required unless the subject says everything. Explain the why and any rollout order
  (core vs worker).

## Scopes used in this repo

| Area | Scope |
| --- | --- |
| `src/core/*` | `core`, or the module: `policy`, `operator`, `chatops` |
| `src/worker/*` | `worker`, `harness`, `runtime` |
| `src/contracts/*` | `contracts` |
| `src/config/*` | `config` |
| `src/adapters/*` | `llm`, `gitlab`, `rabbit`, `store`, `workspace` |
| `src/entrypoints/api` | `api` |
| `scripts/lint` | `lint` |
| `deploy/`, Dockerfile | `deploy` |
| `docs/04-architecture/adr` | `adr` |
| `.agents/`, `.cursor/` | `agents` |
| `.planning/` | `planning` |

Pick the narrowest scope that covers the whole commit. If a commit needs two unrelated scopes,
it is two commits.

Examples from history:

```text
feat(contracts)!: move the worker contract to schema v2
feat(operator)!: drop prompt and profile editing from operator MCP
test(llm): wait for the cursor send before aborting
docs(agents): condense and refresh the memory bank
```

## Staging

```bash
git status --short
git add <explicit paths you changed>
git diff --cached --stat
```

- Never `git add -A` / `git add .`: the tree may hold the user's uncommitted work.
- Never stage `.env*` (except `.env.example`), keys, tokens, `dist/`, or local logs.
- Run `verify-change` before committing.

## Committing on Windows

PowerShell has no heredoc. For a multi-line message, write it to a temporary file with the file
tool, then:

```bash
git commit -F <path-to-message-file>
```

Delete the file afterwards. A one-line message can use `git commit -m "<subject>"`.

## Hooks and history

- A rejected commit: fix the cause and commit again. Never `--no-verify`. Never change git config.
- Never use an interactive wrapper (`git-cz`, `npm run commit`, and similar). Commit with `git commit`.
- Never `--amend` a pushed commit, never force-push, never push without a request.
- If a hook changes files after a successful commit, stage those files and `--amend` only when HEAD
  is not pushed. Otherwise make a new commit.
- Never bump versions, edit the changelog, tag, or publish. release-please owns releases. Do this
  only when the user asks.
