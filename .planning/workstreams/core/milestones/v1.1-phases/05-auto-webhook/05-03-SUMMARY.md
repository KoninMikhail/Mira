---
phase: 05-auto-webhook
plan: "03"
subsystem: api
tags: [webhook, config, onboarding, gitlab, ingress]

requires:
  - phase: 05-auto-webhook
    provides: MembershipCache, runHookReconciler, and GitLabHookAdmin from plans 05-01 and 05-02
provides:
  - readAutoWebhookSettings for the optional auto-webhook env
  - Ingress drop of orphan webhook events (204 and webhook.orphan)
  - api-role wiring of the reconcile loop and isMember
affects: [05-04]

tech-stack:
  added: []
  patterns:
    - "Env parsing stays in src/config; the api composition root wires core and the GitLab adapter"
    - "isMember is omitted from the server options when the feature is off"

key-files:
  created:
    - src/config/auto-webhook.ts
    - src/config/auto-webhook.test.ts
  modified:
    - src/config/index.ts
    - src/entrypoints/api/server.ts
    - src/entrypoints/api/webhook.test.ts
    - src/entrypoints/main.ts

key-decisions:
  - "isMember is spread into the api server only when auto-webhook settings exist, so the key is absent when the feature is off"
  - "HOOK-01 and HOOK-06 stay unmarked in REQUIREMENTS.md; 05-04 marks them when the phase docs exist"

patterns-established:
  - "Pattern: off or invalid-off flags return undefined without reading MIRA_PUBLIC_URL; an on flag validates the public URL and the webhook secret before the loop starts"

requirements-completed: [HOOK-01, HOOK-06]

duration: 12min
completed: 2026-12-18
---

# Phase 5 Plan 03: Auto-webhook Wiring Summary

**Optional auto-webhook env, a 204 drop for events from projects the bot left, and the reconcile loop started only in the api role when the flag is on.**

## Performance

- **Duration:** 12 min
- **Started:** 2026-12-18T11:28:22Z
- **Completed:** 2026-12-18T11:40:44Z
- **Tasks:** 4 (Task 0 preconditions, Tasks 1–3 committed)
- **Files modified:** 6 source files (2 created, 4 edited)

## Accomplishments

- `readAutoWebhookSettings` returns `undefined` when `MIRA_AUTO_WEBHOOK` is unset or a false-like value, and throws on an unknown flag, a missing or non-http(s) `MIRA_PUBLIC_URL`, or an empty webhook secret. The hook URL is the public base without trailing slashes plus `/webhook`. The interval defaults to 300000 ms.
- After the token check, `isMember === false` answers 204, logs `webhook.orphan` with `project` and `kind`, and does not enqueue or call `onNote`. `undefined` and `true` still answer 202. A bad token still answers 401.
- `main.ts` starts `runHookReconciler` with `GitLabHookAdmin` and passes `isMember` only inside `role === 'api'` and only when the feature is on. Other roles do not read the flag.

## Task Commits

Each task was committed atomically:

1. **Task 1: Auto-webhook settings** - `8c2498f` (feat)
2. **Task 2: Drop orphan events at ingress** - `5560d6d` (feat)
3. **Task 2 follow-up: unknown-membership return** - `cb88c20` (fix)
4. **Task 3: Wire the reconcile loop into the api role** - `0e1ffaa` (feat)

**Plan metadata:** this commit (`docs(planning): summarize core 05-03 auto-webhook wiring`)

## Files Created/Modified

- `src/config/auto-webhook.ts` - parses `MIRA_AUTO_WEBHOOK`, `MIRA_PUBLIC_URL`, and `MIRA_HOOK_RECONCILE_MS`
- `src/config/auto-webhook.test.ts` - off, on, URL, interval, and throw cases
- `src/config/index.ts` - re-exports `readAutoWebhookSettings`, `DEFAULT_HOOK_RECONCILE_MS`, and `AutoWebhookSettings`
- `src/entrypoints/api/server.ts` - optional `isMember`; orphan events return 204
- `src/entrypoints/api/webhook.test.ts` - MR and note orphan drops, fail-open, member accept, token-first 401
- `src/entrypoints/main.ts` - api role starts the reconciler and passes `isMember` when the feature is on

## Decisions Made

- `isMember` is added with an object spread only when `readAutoWebhookSettings` returns settings. `exactOptionalPropertyTypes` stays satisfied, and an unset flag does not pass the callback.
- `REQUIREMENTS.md` rows for HOOK-01 and HOOK-06 are not marked complete. They are table rows, not checkboxes, and 05-04 marks HOOK-01 … HOOK-08 when the docs exist. `requirements-completed` above is the plan frontmatter.
- Plan type is `execute` and the tasks are not `tdd="true"`. Tests were written first inside each task. Each task is one commit, as the plan's done lines specify. The type fix is a separate commit because Task 2 had already landed.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] oxlint curly on single-statement loops**
- **Found during:** Task 1 (Auto-webhook settings)
- **Issue:** `for` loops with one statement were braced. oxlint `curly` (multi) rejects that.
- **Fix:** The three loops in `auto-webhook.test.ts` have no braces.
- **Files modified:** `src/config/auto-webhook.test.ts`
- **Verification:** `npm run lint` exited 0. The nine settings tests passed.
- **Committed in:** `8c2498f` (Task 1 commit)

**2. [Rule 1 - Bug] roadmap progress command dropped the plan links**
- **Found during:** Close-out (`roadmap update-plan-progress`)
- **Issue:** The command replaced the rest of the Phase 5 plans line, including `**Plans (4):**` and the four plan links. It also left the milestone status at 2/4.
- **Fix:** Restored the links to 05-01 through 05-04 and set both counts to 3/4 plans executed.
- **Files modified:** `.planning/workstreams/core/ROADMAP.md`
- **Verification:** The Phase 5 section still links 05-01 through 05-04. Phase 6 links are unchanged.
- **Committed in:** this docs commit

**3. [Rule 1 - Bug] unknown-membership helper did not typecheck**
- **Found during:** Task 3 typecheck, in the Task 2 test
- **Issue:** `() => undefined` is rejected by `unicorn/no-useless-undefined`. An empty function with return type `boolean | undefined` is rejected by `tsc` (`TS2355`).
- **Fix:** The helper returns an absent optional `member` field, which is `undefined` at runtime and `boolean | undefined` to the type checker.
- **Files modified:** `src/entrypoints/api/webhook.test.ts`
- **Verification:** `npm run typecheck` exited 0. The unknown-membership test still answers 202 with one enqueued job.
- **Committed in:** `cb88c20`

---

**Total deviations:** 3 auto-fixed (1 blocking, 2 bugs)
**Impact on plan:** Lint, types, and restoring roadmap links the progress command removed. Settings rules, the 204 orphan drop, and the api-only wiring match the spec.

## Issues Encountered

Task 0 asked for no `isMember` match under `src`. Plan 05-01 already exported `MembershipCache.isMember`. `MIRA_AUTO_WEBHOOK` had no match, and `src/config` plus `src/entrypoints` were clean. The preconditions that this plan owns were met.

## User Setup Required

None - no external service configuration required.

## Test counts

| Point | Tests | Pass | Fail | Skipped |
| --- | ---: | ---: | ---: | ---: |
| Task 0 baseline | 1012 | 1011 | 0 | 1 |
| After Task 1 | 1021 | 1020 | 0 | 1 |
| After Task 2 | 1026 | 1025 | 0 | 1 |
| After Task 3 | 1026 | 1025 | 0 | 1 |

`npm run typecheck`, `npm run lint`, and `npm test` exited 0 after Task 1 and after the Task 2 fix. `npm run build` exited 0 after Task 3. `readAutoWebhookSettings`, `runHookReconciler`, and `isMember` in `main.ts` appear only in the imports and inside `role === 'api'`.

## Next Phase Readiness

Ready for 05-04 (reference docs, env templates, memory bank). With the flag unset, `main.ts` does not construct `GitLabHookAdmin` and does not pass `isMember`. Phase 6 (poller removal) was not touched.

## Self-Check: PASSED

- FOUND: `.planning/workstreams/core/milestones/v1.1-phases/05-auto-webhook/05-03-SUMMARY.md`
- FOUND: `8c2498f` `feat(config): read the optional auto-webhook settings`
- FOUND: `5560d6d` `feat(api): drop webhook events from projects the bot left`
- FOUND: `cb88c20` `fix(api): return unknown membership from the orphan test`
- FOUND: `0e1ffaa` `feat(api): reconcile Mira project hooks when MIRA_AUTO_WEBHOOK is on`
- FOUND: `src/config/auto-webhook.ts`, `src/config/auto-webhook.test.ts`, `src/config/index.ts`, `src/entrypoints/api/server.ts`, `src/entrypoints/api/webhook.test.ts`, `src/entrypoints/main.ts`

---

*Phase: 05-auto-webhook*
*Completed: 2026-12-18*
