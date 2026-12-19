---
gsd_state_version: 1.0
milestone: v1.1
milestone_name: project-onboarding
current_phase: none
current_plan: none
status: archived
stopped_at: "v1.1 archived 2026-12-18. Phase dirs are in milestones/v1.1-phases/. Next: /gsd-new-milestone --ws core."
last_updated: "2026-12-18T16:20:00Z"
last_activity: 2026-12-18
progress:
  total_phases: 2
  completed_phases: 2
  total_plans: 7
  completed_plans: 7
  percent: 100
---

# Project State

## Current Position

Phase: Milestone v1.1 complete
Plan: —
**Status:** Awaiting next milestone
**Current Phase:** none
**Last Activity:** 2026-12-18
**Last Activity Description:** v1.1 archived; phases 5 and 6 moved to milestones/v1.1-phases/

## Progress

**Phases Complete:** 2 / 2
**Current Plan:** Not started

## Accumulated Context

### Decisions

- 2026-12-16: Removal from core starts only after worker Phase 7. Phase 3 (typed delivery) may start earlier, once worker Phases 1, 2, and 6 are done.
- 2026-12-16: `src/config/profiles.ts` and `src/core/findings/order.ts` stay in core (OD-1; publishers use `orderFindings`).
- 2026-12-16: `src/core/routing/envelope.ts` is typed-only and is deleted in Phase 3.
- 2026-12-16: Phase 1 makes `MIRA_EXECUTION` other than `worker` fail at startup instead of being ignored.
- 2026-12-16: Core `loadConfig` is GitLab-only. `PUT /admin/secrets` rotates `GITLAB_TOKEN` and rejects `LLM_API_KEY`. RM-01 stays open until the dev-stack dry-run is recorded.
- 2026-12-16: Contract types are imported from `src/contracts/worker`. `src/adapters/engine` is deleted. `classifyUnavailableError` is gone.
- 2026-12-16: `DEFAULT_MAX_FINDINGS` lives in `src/core/dispatch`. `order.ts` stays for publishers. `ReviewContext` and `ReviewUnit` are removed from core domain. RM-02's listed removals are done. Phase 0 stays open.
- 2026-12-16: Typed-delivery is deleted from core, adapters, entrypoints, and deploy. `migratePostgres` drops `typed_delivery_request` idempotently. RM-03 is complete. Phase 0 stays open. Worker STATE current_phase was not changed. Live Postgres was not used; `schema.test.ts` is the proof.
- 2026-12-16: The runtime image is two targets on `node:26-bookworm-slim`. Core has no git and no model SDKs and does not copy `schema/`. Worker has git, keeps the SDKs, omits optional `pg`, and copies `schema/`. `ROLE=worker` throws. Core may not import `adapter` or `tools-adapter`. RM-04 is complete. Phase 0 stays open. Worker STATE current_phase was not changed.
- 2026-12-16: Prod api, poller, and orchestrator use `mira-review-bot:core` and do not mount checkouts. The worker service uses `mira-review-bot:worker`, Compose file secrets, and `deploy/.env.worker` so core's env_file does not receive worker settings. Phase 0 stays open. Worker STATE current_phase was not changed.
- 2026-12-16: Living docs say core dispatches and the worker executes. Phase 0 stays open. Worker STATE current_phase was not changed. Production cutover was not claimed. RM-05 is documented. The roadmap phase checkbox stays open.
- 2026-12-18: Phase 0 is closed as-is. Decision: go accepts the worker 06-05 review. Production env, the window, log counts, and the image-tag drill were not collected.
- 2026-12-18: Milestone v1.0 is archived without `VERIFICATION.md` files. No git tag: release-please owns tags. v1.1 numbering continues at 5.
- 2026-12-18: Closing a core milestone moves that milestone's phase directories to `milestones/vX.Y-phases/`. v1.0 phases 0–4 and v1.1 phases 5–6 are both moved. No git tag.
- 2026-12-18: v1.1 onboarding signal is the Maintainer role, found by scheduled reconcile. No admin token or System Hook. An orphan hook after removal is accepted; ingress drops its events. The secret is rewritten when a project enters the Maintainer set.
- 2026-12-18: The poller role and `discovery` are removed in Phase 6; a config with `discovery` fails at load. No backfill review of already open MRs on onboarding (Future).
- 2026-12-18: Phase 5 spec: reconcile runs in `api`; duplicate hooks are deleted on the next pass (lowest id kept) instead of a lock; orphan = not a member at any access level; ingress fails open before the first pass; env `MIRA_AUTO_WEBHOOK`, `MIRA_PUBLIC_URL`, `MIRA_HOOK_RECONCILE_MS` (default 300000).
- 2026-12-18: Phase 6 spec: every core role requires `MIRA_STORE=postgres`; the SQLite store stays unreachable (follow-up). `npm run format:check` already fails on 71 files and is not a plan gate.
- [Phase 05]: Synced ids that left the Maintainer set are deleted during Set iteration, because oxlint rejects a spread copy and deleting the current id does not skip the next. — A small Set script deleted the current element and the following ids stayed.
- [Phase 05]: GitLab adapter tests follow oxlint curly, and client.test.ts omits unused jsonResponse — A single-statement if has no braces. DELETE sends no JSON body, so the copied helper is an unused var.
- [Phase 05]: isMember is spread into the api server only when auto-webhook settings exist, so the key is absent when the feature is off — exactOptionalPropertyTypes rejects an explicit undefined optional. A missing key keeps the previous accept path when the flag is off.
- [Phase 05]: Auto-webhook docs ship with the feature off by default. Live GitLab check skipped: unit tests only; no live GitLab check. DOC-01 stays open until Phase 6. — No throwaway GitLab project or reachable MIRA_PUBLIC_URL was provided. DOC-01 also covers removing polling docs.
- [Phase 06]: ROLE=poller throws a dedicated error; Role is only api | orchestrator; every core role requires MIRA_STORE=postgres — The poller exemption from the worker ledger is gone, and a removed role must not look like a typo.
- [Phase 06]: main.ts no longer keeps a handled set or passes onCiMayChange; the pipeline hook stays for its tests — Only the poller added to the set. Pipeline tests still call the optional hook.
- [Phase 06]: parsePolicyConfig rejects a root discovery key with the removal message; ExplicitDiscovery is gone — Projects connect through webhooks, so the explicit list has no consumer. Silent ignore was rejected.
- [Phase 06]: Living docs follow the code. — Historical decision text was left as it stood on this date.
- [Phase 06]: Living docs name a GitLab webhook (hand-made or MIRA_AUTO_WEBHOOK) and ChatOps as the triggers. — 06-01 and 06-02 removed the poller and discovery from the code.

### Blockers/Concerns

- Prod soak evidence was waived, not collected. Do not treat E2–F3 as passed.

## Session Continuity

**Stopped At:** v1.1 archived. Next milestone is not started.
**Resume File:** None

## Performance Metrics

| Phase | Duration | Tasks | Files |
|-------|----------|-------|-------|
| Phase 05 P01 | 12min | 4 tasks | 10 files |
| Phase 05 P02 | 10min | 3 tasks | 5 files |
| Phase 05 P03 | 12min | 4 tasks | 6 files |
| Phase 05 P04 | 4min | 5 tasks | 13 files |
| Phase 06 P01 | 9min | 3 tasks | 24 files |
| Phase 06 P02 | 5min | 3 tasks | 10 files |
| Phase 06 P03 | 11min | 4 tasks | 32 files |
