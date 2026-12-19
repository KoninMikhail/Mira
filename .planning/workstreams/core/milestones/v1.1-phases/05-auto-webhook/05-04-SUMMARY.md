---
phase: 05-auto-webhook
plan: "04"
subsystem: docs
tags: [adr, webhook, onboarding, env, gitlab]

requires:
  - phase: 05-auto-webhook
    provides: api-role reconcile loop and orphan ingress from plan 05-03
provides:
  - for auto-webhook by Maintainer membership
  - Reference and operations docs for the env, port, and log events
  - Env templates with the feature off by default
affects: [06-remove-poller]

tech-stack:
  added: []
  patterns:
    - "Auto-webhook stays off unless MIRA_AUTO_WEBHOOK is true, 1, or on"
    - "Memory bank links to instead of copying the decision"

key-files:
  created:
    - The decision record was removed when the ADR log was cleared on 2026-12-19.
  modified:
    - docs/04-architecture/triggers.md
    - docs/03-reference/environment.md
    - docs/03-reference/ports.md
    - docs/05-operations/deployment.md
    - docs/05-operations/observability.md
    - docs/_ai/architecture.md
    - docs/_ai/codebase-map.md
    - docs/_ai/tech-stack.md
    - docs/_ai/integrations.md
    - .env.example
    - scripts/app/gen-secrets.sh

key-decisions:
  - "unit tests only; no live GitLab check"
  - "DOC-01 traceability stays Pending until Phase 6 supersedes "

patterns-established:
  - "Pattern: env templates keep MIRA_AUTO_WEBHOOK=false and comment out MIRA_PUBLIC_URL"

requirements-completed: [DOC-01]

duration: 4min
completed: 2026-12-18
---

# Phase 5 Plan 04: Auto-webhook Documentation Summary

** the reference docs for optional auto-webhook reconcile, with the feature off by default in the env templates.**

## Performance

- **Duration:** 4 min
- **Started:** 2026-12-18T11:46:42Z
- **Completed:** 2026-12-18T11:50:27Z
- **Tasks:** 5 (Tasks 0–3 done, Task 4 skipped)
- **Files modified:** 13

## Accomplishments

- records reconcile by Maintainer membership and the rejected alternatives (system hook, group webhook, hand-made hooks, a Postgres lock).
- Reference and operations docs name `MIRA_AUTO_WEBHOOK`, `MIRA_PUBLIC_URL`, `MIRA_HOOK_RECONCILE_MS`, `ProjectHookAdmin`, and the reconcile log events.
- `.env.example` and `scripts/app/gen-secrets.sh` leave the feature off (`MIRA_AUTO_WEBHOOK=false`). Polling sections were not removed.

## Task Commits

Each task was committed atomically:

1. **Task 1: ** - `e22c6af` (docs)
2. **Task 2: Reference and operations docs, env templates** - `ac884bb` (docs)
3. **Task 3: Memory bank** - `15141df` (docs)

Task 0 was a precondition check and has no commit. Task 4 was not executed live.

**Plan metadata:** this commit (`docs(05-04): complete auto-webhook documentation plan`)

## Files Created/Modified

- The decision record was removed when the ADR log was cleared on 2026-12-19.
- `docs/04-architecture/triggers.md` - `## Auto-webhook (optional)` after Option B
- `docs/03-reference/environment.md` - webhook secret and the three auto-webhook variables
- `docs/03-reference/ports.md` - `ProjectHookAdmin` / `GitLabHookAdmin`
- `docs/05-operations/deployment.md` - env defaults and the Auto-webhook paragraph
- `docs/05-operations/observability.md` - reconcile and `webhook.orphan` log rows
- `.env.example` - feature off by default
- `scripts/app/gen-secrets.sh` - `MIRA_AUTO_WEBHOOK=false` and a commented public URL
- `docs/_ai/architecture.md` - api role mentions optional hook reconcile
- `docs/_ai/codebase-map.md` - `onboarding/` and `hooks.ts`
- `docs/_ai/tech-stack.md` - the three optional env names
- `docs/_ai/integrations.md` - Maintainer hook management when the feature is on

## Decisions Made

- The live GitLab check was skipped: unit tests only; no live GitLab check. No throwaway project and no reachable `MIRA_PUBLIC_URL` were provided. The api process was not started.
- DOC-01 stays Pending in the traceability table. This plan adds and the auto-webhook docs. Phase 6 still has to supersede and remove the polling docs. `requirements-completed` above is the plan frontmatter id.
- The ADR body is the plan text. It uses the repo header (Status, Date, Scope, Context links) and does not add a References section.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] `GITLAB_WEBHOOK_SECRET` had no row in environment.md**
- **Found during:** Task 0 / Task 2 (Reference and operations docs)
- **Issue:** The plan adds three rows next to `GITLAB_WEBHOOK_SECRET` and one sentence on that row. `environment.md` did not list the variable. `.env.example` and `gen-secrets.sh` did.
- **Fix:** Added the secret row (shared `X-Gitlab-Token` secret; required when `MIRA_AUTO_WEBHOOK` is on) and the three auto-webhook rows beside it.
- **Files modified:** `docs/03-reference/environment.md`
- **Verification:** `MIRA_AUTO_WEBHOOK` matches in `environment.md`. `git diff --check` was clean.
- **Committed in:** `ac884bb` (Task 2 commit)

---

**2. [Rule 1 - Bug] roadmap progress command dropped the plan links**
- **Found during:** Close-out (`roadmap update-plan-progress`)
- **Issue:** The command replaced the rest of the Phase 5 plans line, including `**Plans (4):**` and the four plan links. The status line stayed at 3/4.
- **Fix:** Restored the links to 05-01 through 05-04, set the count to 4/4 plans complete, and marked Phase 5 complete.
- **Files modified:** `.planning/workstreams/core/ROADMAP.md`
- **Verification:** The Phase 5 section links 05-01 through 05-04. Phase 6 links are unchanged.
- **Committed in:** this docs commit

---

**Total deviations:** 2 auto-fixed (1 blocking, 1 bug)
**Impact on plan:** The missing secret row was required to place the three new variables and the "required when auto-webhook is on" sentence. Restoring roadmap links keeps the phase navigable. No product behavior change.

## Issues Encountered

Task 0 asked for one `runHookReconciler` match in `src/entrypoints/main.ts`. The import and the call are two matches. The reconciler is wired. That precondition's intent is met.

## User Setup Required

None - no external service configuration required.

## Live check

unit tests only; no live GitLab check

## Next Phase Readiness

Phase 5 plans are done. Ready for Phase 6 (remove the poller). Polling docs are still in place. With the flag unset, behavior is unchanged.

## Self-Check: PASSED

- FOUND: `.planning/workstreams/core/milestones/v1.1-phases/05-auto-webhook/05-04-SUMMARY.md`
- FOUND: `e22c6af` `docs(adr): record auto-webhook by Maintainer membership`
- FOUND: `ac884bb` `docs: document the optional auto-webhook reconcile`
- FOUND: `15141df` `docs(ai): note the auto-webhook reconcile in the memory bank`
- The decision record was removed when the ADR log was cleared on 2026-12-19.
- FOUND: `.env.example` `MIRA_AUTO_WEBHOOK=false`
- FOUND: `scripts/app/gen-secrets.sh` `MIRA_AUTO_WEBHOOK=false`

---

*Phase: 05-auto-webhook*
*Completed: 2026-12-18*
