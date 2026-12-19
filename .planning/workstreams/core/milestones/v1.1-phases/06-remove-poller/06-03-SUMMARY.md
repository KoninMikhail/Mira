---
phase: 06-remove-poller
plan: "03"
subsystem: docs
tags: [docs, adr, webhooks, poller, memory-bank]

requires:
  - phase: 06-remove-poller
    provides: poller role and policy discovery already removed from the code
provides:
  - marked Superseded by; frozen body unchanged
  - Living docs describe webhook (hand-made or MIRA_AUTO_WEBHOOK) and ChatOps as the triggers
  - Memory bank lists core roles api and orchestrator
affects: []

tech-stack:
  added: []
  patterns:
    - "A superseded ADR gets a header line and a README status change; the body stays frozen"

key-files:
  created: []
  modified:
    - The decision record was removed when the ADR log was cleared on 2026-12-19.
    - docs/04-architecture/triggers.md
    - docs/03-reference/policy-config.md
    - docs/03-reference/environment.md
    - docs/05-operations/deployment.md
    - docs/_ai/architecture.md

key-decisions:
  - "The decision record was removed when the ADR log was cleared on 2026-12-19."
  - "Living docs name a GitLab webhook (hand-made or MIRA_AUTO_WEBHOOK) and ChatOps as the triggers."

patterns-established:
  - "Removal sentences (was removed, are rejected) are the only living-doc mentions of the poller"

requirements-completed: [DOC-01]

duration: 11min
completed: 2026-12-18
---

# Phase 6 Plan 03: Sync docs after the poller removal Summary

**Living docs and the memory bank describe webhook and ChatOps triggers for roles `api` and `orchestrator`**

## Performance

- **Duration:** 11 min
- **Started:** 2026-12-18T12:41:00Z
- **Completed:** 2026-12-18T12:52:00Z
- **Tasks:** 4
- **Files modified:** 32

## Accomplishments

- The decision record was removed when the ADR log was cleared on 2026-12-19.
- Architecture, reference, guides, operations, and concept docs no longer describe `ROLE=poller`, `POLL_INTERVAL_MS`, or a `discovery` section as current behavior.
- The memory bank lists core roles `api` and `orchestrator` and points triggers at a webhook (hand-made or auto) and ChatOps.

## Task Commits

Each task was committed atomically:

1. **Task 0: Preconditions** — no commit (checks only)
2. **Task 1: architecture docs** — `ce844ed` (docs)
3. **Task 2: Reference docs and guides** — `92bbca1` (docs)
4. **Task 3: Operations and concepts** — `c183d80` (docs)
5. **Task 4: Memory bank** — `4c4433c` (docs)

## Files Created/Modified

- The decision record was removed when the ADR log was cleared on 2026-12-19.
- `docs/04-architecture/README.md` — triggers bullet and the 006 row
- `docs/04-architecture/triggers.md` — polling option removed; webhook and ChatOps remain
- `docs/04-architecture/overview.md` — roles `api` and `orchestrator`; auto-webhook ingress row
- `docs/04-architecture/worker-layer.md` — poller node and role lists removed
- `docs/04-architecture/presence-and-ci-wait.md` — re-enqueue after `CI_RETRY_MS`, then a later webhook
- `docs/04-architecture/review-pipeline.md` — a project is enabled when its webhook reaches Mira
- `docs/README.md` — webhook edge to `api`
- `docs/03-reference/cli.md`, `environment.md`, `integrations-api.md`, `mcp-config.md`, `policy-config.md`, `ports.md` — poller, `POLL_INTERVAL_MS`, `VcsMrLister`, and `discovery` removed or marked rejected
- `docs/02-guides/README.md`, `configure-project-policy.md`, `local-development.md`, `performance-scaling.md`, `run-review-poc.md` — webhook connection story
- `docs/00-onboarding/README.md` — roles `api` and `orchestrator`
- `docs/05-operations/README.md`, `deployment.md`, `observability.md` — webhook-only operations text
- `docs/01-concepts/domain-glossary.md`, `requirements.md`, `typed-review-workers.md` — discovery and poller wording updated
- `docs/_ai/architecture.md`, `codebase-map.md`, `integrations.md`, `project-brief.md`, `tech-stack.md` — short digest aligned with the code

## Decisions Made

- The decision record was removed when the ADR log was cleared on 2026-12-19.
- Living docs name a GitLab webhook (hand-made or `MIRA_AUTO_WEBHOOK`) and ChatOps as the triggers. Core roles are `api` and `orchestrator`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Webhook section still said the handler was not wired**
- **Found during:** Task 1 (and architecture docs)
- **Issue:** After deleting Option A, `triggers.md` Option B and the overview webhook row still said the webhook was not wired in `main.ts`.
- **Fix:** Option B opens with `ROLE=api`. The overview webhook row is implemented, and the webhook edge to the queue is solid.
- **Files modified:** `docs/04-architecture/triggers.md`, `docs/04-architecture/overview.md`
- **Verification:** `git diff --check`
- **Committed in:** `ce844ed` (Task 1 commit)

**2. [Rule 1 - Bug] Unknown ROLE text still listed `poller` as expected**
- **Found during:** Task 2 (Reference docs and guides)
- **Issue:** `environment.md` said a missing role is fatal with `expected api|poller|orchestrator`. `parseRole` says `expected api|orchestrator`.
- **Fix:** The sentence matches the code. `ROLE=poller` stays in the "are rejected" sentence.
- **Files modified:** `docs/03-reference/environment.md`
- **Verification:** `git diff --check`
- **Committed in:** `92bbca1` (Task 2 commit)

**3. [Rule 1 - Bug] Dev compose sentence said every role runs `main.ts`**
- **Found during:** Task 2 (Reference docs and guides)
- **Issue:** After naming the worker in that paragraph, the next sentence said each role runs `src/entrypoints/main.ts`. The worker service runs `src/entrypoints/worker/main.ts`.
- **Fix:** The paragraph names both entrypoints.
- **Files modified:** `docs/02-guides/local-development.md`
- **Verification:** `git diff --check`
- **Committed in:** `92bbca1` (Task 2 commit)

**4. [Rule 1 - Bug] Memory-bank digest still named `VcsMrLister`**
- **Found during:** Task 4 (Memory bank)
- **Issue:** `integrations.md` said `GitLabReader` implements `VcsReader` + `VcsMrLister`. The port was deleted in 06-01.
- **Fix:** The digest says `VcsReader` only.
- **Files modified:** `docs/_ai/integrations.md`
- **Verification:** `git diff --check`
- **Committed in:** `4c4433c` (Task 4 commit)

---

**Total deviations:** 4 auto-fixed (4 bug)
**Impact on plan:** Each fix makes a sentence match the code in a file this plan already edits. No new docs and no product code.

## Remaining poller and discovery matches

`rg -n -i "poller|POLL_INTERVAL|discovery\.projects|runPoller" docs --glob '!docs/01-concepts/roadmap.md'`:

Removal sentences (`are rejected`):

- `docs/_ai/tech-stack.md:28`
- `docs/05-operations/deployment.md:98`
- `docs/05-operations/deployment.md:181`
- `docs/02-guides/local-development.md:51`
- `docs/00-onboarding/README.md:61`
- `docs/03-reference/environment.md:22`
- `docs/03-reference/environment.md:44`

The decision record was removed when the ADR log was cleared on 2026-12-19.

`discovery:`:

- `docs/03-reference/policy-config.md:16` — the required rejection quote `config.discovery: removed; delete this key (projects connect through webhooks)`.
- The decision record was removed when the ADR log was cleared on 2026-12-19.

`deploy` has no `discovery:`.

Task 0 starting list (files under `docs` matching `poller|POLL_INTERVAL|discovery`, ADR bodies excluded from the later check): architecture, integrations, codebase-map, tech-stack, observability, deployment, ports, environment, triggers, onboarding, docs/README, operations README, local-development, roadmap (not edited), requirements, domain-glossary, performance-scaling, integrations-api, cli, overview, typed-review-workers, review-pipeline, worker-layer, project-brief, configure-project-policy, guides README, run-review-poc, custom-model-mcp (not edited; unrelated "discovery"), mcp-config, presence-and-ci-wait, policy-config.

## Issues Encountered

- `roadmap update-plan-progress` set phase 6 to `3/3 plans complete` and stripped the `**Plans (3):**` links. Links for 06-01..06-03 were restored. Phase 5 links (05-01..05-04) were untouched.
- `state update-progress` set frontmatter to 7/7 plans and 100%. The body still said 1/2 phases and "Completed 06-02-PLAN.md". Those lines were set to 2/2 and Completed 06-03-PLAN.md.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Phase 6 plans are 3/3. Both v1.1 phases are ticked. The milestone is ready for `/gsd-complete-milestone`.
- Auto-webhook (`MIRA_AUTO_WEBHOOK`) stays. This plan did not remove it.
- `docs/01-concepts/roadmap.md` was not rewritten. The decision record was removed when the ADR log was cleared on 2026-12-19.

## Self-Check: PASSED

- FOUND: `.planning/workstreams/core/milestones/v1.1-phases/06-remove-poller/06-03-SUMMARY.md`
- FOUND: `ce844ed` `docs(architecture): supersede and drop the poller from architecture docs`
- FOUND: `92bbca1` `docs: drop the poller and policy discovery from reference docs and guides`
- FOUND: `c183d80` `docs(operations): describe webhook-only triggers after the poller removal`
- FOUND: `4c4433c` `docs(ai): sync the memory bank after the poller removal`
- FOUND: header link to and status `Superseded`
