# Mira Review Bot

## What This Is

Mira is an autonomous code-review service for merge requests in self-hosted GitLab. It collects the diff, runs Cursor, and publishes structured findings back to the MR. It is a consultant for the team lead, not a merge block.

Code for phases 0–2 is already in the repository: webhook, ChatOps, the CLI engine, dry-run, and the GitLab publisher. Core v1.1 removed the poller and policy `discovery`; a project is connected by Maintainer membership (auto-webhook) or a hand-made hook. The nearest work is to bring the service to a safe live launch: retry of failed reviews, an honest result, and secrets that do not leak to the agent or onto disk.

## Core Value

On an MR event the team gets one clear review: bugs, mismatches with the task, and explicit omissions, without duplicates and without the right to merge.

## Requirements

### Validated

- ✓ Review of an open MR from the diff through the CLI engine — existing
- ✓ Run idempotency by MR and SHA, dry-run publication to the log — existing
- ✓ Webhook and ChatOps `@mira` put a job on the queue — existing. The poller was removed in core v1.1 Phase 6.
- ✓ The GitLab publisher can post a summary and discussions, and is off by default — existing
- ✓ Project policy, the findings schema, and the hexagon of ports — existing
- ✓ v1.1 Phase 5: Maintainer membership registers one Mira project hook; events from a project the bot left are dropped — [05-VERIFICATION.md](workstreams/core/milestones/v1.1-phases/05-auto-webhook/05-VERIFICATION.md)
- ✓ v1.1 Phase 6: the poller role and policy `discovery` are gone — [06-VERIFICATION.md](workstreams/core/milestones/v1.1-phases/06-remove-poller/06-VERIFICATION.md)

### Active

- [ ] REL-01 … REL-04 — a failed review is not lost and is not run twice
- [ ] COR-01 … COR-04 — the result is honest: degradations, `--full`, inline, checkout cleanup
- [ ] SEC-01 … SEC-03 — the agent and the disk do not see extra secrets; a webhook without a secret does not listen

### Out of Scope

- Mandatory Approve and a merge ban — Mira is not a gate
- Running tests and linters instead of CI — CI is context only
- A job inside GitLab CI — a separate service
- Auto-fix and a cloud engine — a scale phase, not this pass

## Context

The stack and the boundaries are already fixed in `docs/`. The code map is in `.planning/codebase/`. The live gaps are in `.planning/codebase/CONCERNS.md`: the poller marks a SHA as handled before success, `@mira review --full` does not bypass `seen`, inline positions are not wired, `cursor-agent` inherits the whole env, and the token remains in the clone URL.

The method for further work: first the phase specification (what and why, verifiable criteria), then the plan and the code via a red test → a green test → refactoring.

## Constraints

- **Stack**: TypeScript ESM, Node ≥24 — the runtime already adopted
- **Architecture**: the core does not depend on GitLab or Cursor; the wiring is only in `src/entrypoints/main.ts`
- **Model**: Cursor Grok 4.6 Fast; the engine is still the CLI behind the `ReviewEngine` port
- **Secrets**: do not commit `.env` or tokens

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| The next pass is reliability, honesty of the result, and secrets, not a new engine | Phases 0–2 are already in the code; a live launch is blocked by the gaps from CONCERNS | — Pending |
| Phase specification before the plan and the code | First lock the verifiable "what", then the "how" | — Pending |
| New behavior code comes with a failing test before the implementation | Regressions of these gaps are already described; they can be caught by a test | — Pending |
| Planning in git | The team sees the phases and the requirements in the repository | — Pending |
| Execution mode YOLO; the agent model is the current session | Do not block every step; Claude profiles do not resolve here | — Pending |

## Evolution

This document is updated at phase and milestone boundaries.

**After each phase:**
1. A requirement is refuted → into Out of Scope with a reason
2. A requirement is validated → into Validated with a link to the phase
3. A new requirement → into Active
4. A decision → into Key Decisions
5. "What This Is" is still true → correct it if it has drifted

**After a milestone:** check Core Value, Out of Scope, and Context against the code.

---
*Last updated: 2026-12-18 after core v1.1 Phase 6 (poller removed)*
