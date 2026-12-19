# Milestones: core workstream

Closing a milestone moves that milestone's phase directories from `phases/` to `milestones/vX.Y-phases/`.

## v1.1 project-onboarding (archived 2026-12-18)

**Goal:** giving Mira the Maintainer role connects a project. The poller role and policy `discovery` go away.

**Phases:** 5–6, 7 plans, every plan with a summary and a passed verification. Archive: [roadmap](./milestones/v1.1-ROADMAP.md), [requirements](./milestones/v1.1-REQUIREMENTS.md), phase files in [`milestones/v1.1-phases/`](./milestones/v1.1-phases/).

**Delivered:**

- With `MIRA_AUTO_WEBHOOK` on, the `api` role keeps one Mira project hook in each project where the bot is Maintainer or Owner.
- An event from a project the bot has left is answered `204` and is not enqueued. Before the first successful pass, ingress fails open.
- `ROLE=poller` fails at startup. No poller service remains in compose. A policy file with `discovery` fails at load.
- Living docs and the memory bank match the code, including auto-webhook and the poller removal.

**Known debt:**

- No live GitLab check of the reconcile loop. Verification used unit tests.
- No milestone audit file. Phase verifications passed (19/19 and 11/11).
- Code review left advisory findings: hook URL identity, a too-large reconcile interval, a whitespace webhook secret, and the Postgres guard running after the SQLite store opens. `onCiMayChange` is intentionally not wired; that matches the phase 6 spec.
- No git tag: release-please owns tags.

## v1.0 core-cleanup (archived 2026-12-18)

**Goal:** after the worker cutover, `core` keeps only state, decisions, and publication.

**Phases:** 0–4, 10 plans, every plan with a summary. Archive: [roadmap](./milestones/v1.0-ROADMAP.md), [requirements](./milestones/v1.0-REQUIREMENTS.md), phase files in [`milestones/v1.0-phases/`](./milestones/v1.0-phases/).

**Delivered:**

- `core` has no model path: no engine ports, no `LLM_*`, `MIRA_EXECUTION` other than `worker` fails at startup.
- Execution logic (context, partition, aggregate, normalize, validation, failure classification, HTTP model adapters) lives only in `src/worker/`.
- The unwired typed-delivery subsystem is deleted; the Postgres migration drops `typed_delivery_request`.
- Separate `core` and `worker` image targets; prod compose runs them with per-service env and file secrets.
- Living docs and the memory bank describe the split.

**Known debt:**

- No phase has a `VERIFICATION.md`.
- Phase 0 prod checks (env, soak window, inline log counts, image-tag drill) were waived, not collected.
- The RM-01 dev-stack dry-run was not recorded.
