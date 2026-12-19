---
phase: 06-remove-poller
plan: "02"
subsystem: policy
tags: [policy, discovery, webhooks, breaking-change]

requires:
  - phase: 06-remove-poller
    provides: poller role and entrypoint already removed so discovery has no consumer
provides:
  - PolicyConfig has no discovery field and ExplicitDiscovery is gone
  - parsePolicyConfig rejects a root discovery key with the removal message
  - Policy harness, operator MCP text, composition root, and the example config omit discovery
affects: [06-remove-poller]

tech-stack:
  added: []
  patterns:
    - "A removed policy key fails at load and tells the operator to delete it"

key-files:
  created: []
  modified:
    - src/core/policy/types.ts
    - src/core/policy/index.ts
    - src/config/policy-config.ts
    - src/core/policy/policy.test.ts
    - src/adapters/operator/policy-harness.ts
    - src/adapters/operator/mcp/server.ts
    - src/entrypoints/main.ts
    - deploy/config.example.yml

key-decisions:
  - "A policy file with a top-level discovery key fails at load; the message names the key and says to delete it"
  - "PolicyConfig is defaults and projects only; the harness and built-in defaults no longer write discovery"

patterns-established:
  - "Removed policy keys fail closed with a delete-this-key message instead of being ignored"

requirements-completed: [POLL-02]

duration: 5min
completed: 2026-12-18
---

# Phase 6 Plan 02: Remove discovery Summary

**A policy file that still has `discovery` fails at load, and the policy model, harness, composition root, and example config no longer carry an explicit project list**

## Performance

- **Duration:** 5 min
- **Started:** 2026-12-18T12:34:21Z
- **Completed:** 2026-12-18T12:39:00Z
- **Tasks:** 3
- **Files modified:** 10

## Accomplishments

- `ExplicitDiscovery` is deleted. `PolicyConfig` is `defaults` plus `projects`.
- `parsePolicyConfig` throws `config.discovery: removed; delete this key (projects connect through webhooks)` when the root object has `discovery`, for any value. A document without the key still loads.
- The policy harness serializes YAML without `discovery`. Operator MCP `read_policy` describes defaults and projects. `main.ts` no longer tracks discovery projects. `deploy/config.example.yml` points projects at webhooks.

## Task Commits

Each task was committed atomically:

1. **Task 0: Preconditions** — no commit (checks only)
2. **Task 1: Parser and model** and **Task 2: Harness, operator MCP, composition root, example config** — `0acb07f` (feat)

The plan says the tree does not compile between Task 1 and Task 2, so they share one commit.

## Files Created/Modified

- `src/core/policy/types.ts` — `ExplicitDiscovery` and `PolicyConfig.discovery` removed
- `src/core/policy/index.ts` — `ExplicitDiscovery` dropped from the type export
- `src/config/policy-config.ts` — `parseDiscovery` deleted; a present `discovery` key fails at the root
- `src/core/policy/policy.test.ts` — fixtures drop `discovery`; the new test covers absent and present keys
- `src/config/route-catalog.test.ts` — `LEGACY` fixture no longer includes `discovery`
- `src/adapters/operator/policy-harness.ts` — serialized YAML has defaults and projects only
- `src/adapters/operator/policy-harness.test.ts` — fixtures and object literals drop `discovery`
- `src/adapters/operator/mcp/server.ts` — `read_policy` description is defaults and projects
- `src/entrypoints/main.ts` — built-in defaults and the harness editor no longer track discovery projects
- `deploy/config.example.yml` — discovery block replaced by the webhook comment

## Decisions Made

- A leftover `discovery` key fails at load. Silent ignore was already rejected in the phase spec.
- Tests for the rejection were written first and seen failing (`config.discovery: required`). The plan's done block is one commit, so the failing test and the implementation share `0acb07f`.

## Deviations from Plan

None - plan executed exactly as written.

`deploy/docker-compose.dev.yml` is in the plan's file list with a conditional: delete a header sentence that points discovery at real paths. That sentence is already absent, so the file was not edited.

## Issues Encountered

- `state add-decision --summary-file` rejected a path outside the repo. The decision was added with `--summary` instead.
- `roadmap update-plan-progress` set phase 6 to `2/3 plans executed` and stripped the `**Plans (3):**` links on that line. Links for 06-01..06-03 were restored. Phase 5 links were untouched. The status line was set to `2/3` by hand.
- `state update-progress` reported 86% (6/7). Frontmatter `percent` stayed 50 and `current_plan` stayed 2. Both were set to 86 and 3 so they match the body (`Plan: 3 of 3`).

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Ready for 06-03. Living docs and still describe polling and `discovery`; that plan owns the docs sweep.
- `rg -n "discovery" src deploy` matches only the removal error in `policy-config.ts`, its test in `policy.test.ts`, and the unrelated `src/adapters/llm/opencode/prompt.test.ts` line.
- `npm run typecheck`, `npm run lint`, `npm test` (1019 pass, 1 skipped), and `npm run build` passed. `deploy/config.example.yml` loads through `loadPolicyConfigFile`.

## Self-Check: PASSED

- FOUND: `.planning/workstreams/core/milestones/v1.1-phases/06-remove-poller/06-02-SUMMARY.md`
- FOUND: `0acb07f` `feat(policy)!: remove discovery from the policy config`
- FOUND: `src/config/policy-config.ts` exact removal error
- FOUND: `src/core/policy/types.ts` without `ExplicitDiscovery`
- FOUND: `deploy/config.example.yml` webhook comment and no `discovery` key

---
*Phase: 06-remove-poller*
*Completed: 2026-12-18*
