---
phase: 05-auto-webhook
verified: 2026-12-18T12:50:00Z
status: passed
score: 19/19 must-haves verified
overrides_applied: 0
deferred:
  - truth: " is marked superseded, and policy-config.md plus the polling docs match a codebase with no poller."
    addressed_in: "Phase 6"
    evidence: "DOC-01 is mapped to phases 5 and 6. Phase 6 success criteria require ROLE=poller to fail at startup, a policy file with discovery to fail at load, no poller service in deploy, and docs that do not describe polling as a trigger. Plan 05-04 must-have: polling docs are not removed in this phase."
---

# Phase 5: Auto-webhook reconcile Verification Report

**Phase Goal:** giving Mira the Maintainer role is enough to connect a project. Removing it leaves an orphan hook whose events are dropped.
**Verified:** 2026-12-18T12:50:00Z
**Status:** passed
**Re-verification:** No — initial verification

## Goal Achievement

The goal holds in the codebase. With `MIRA_AUTO_WEBHOOK` on, the `api` role lists Maintainer projects and writes exactly one Mira hook (create, or update of an existing URL match, including the current secret). With the flag off, no hook client is constructed. After a project leaves the member set, ingress answers `204`, logs `webhook.orphan`, and does not enqueue.

The optional live GitLab check was skipped (no throwaway project). It is residual risk, not a gap: the plan marks that check optional, and the decision, the REST body, the orphan HTTP path, and the `api`-only branch are all present and unit-tested.

### Observable Truths

| # | Truth | Status | Evidence |
| --- | --- | --- | --- |
| 1 | With the flag on, a project where Mira gets Maintainer has one Mira hook after one interval, and an MR event from it reaches the queue. | ✓ VERIFIED | `runHookReconciler` calls `reconcileOnce` immediately, then sleeps `intervalMs`. Maintainer listing uses `min_access_level` 40 (Owner is included as "at least 40"). No URL match yields `create`; `GitLabHookAdmin.createHook` posts MR + note events, `push_events: false`, SSL on, and the token. A member MR is `202` with one enqueued job (`webhook.test.ts`). |
| 2 | A second reconcile pass creates nothing; a pre-existing manual hook is reused. | ✓ VERIFIED | A correct hook with `synced: true` returns `[]` (`decide-hook.ts`). `reconcileOnce` counts that as `unchanged` and does not call update. An unsynced correct hook is `update`, not `create` (`reconcile.test.ts`). |
| 3 | After Mira is removed, events from the orphan hook return 2xx and are not enqueued. | ✓ VERIFIED | Membership is the Guest listing. A project absent from the last successful replace makes `isMember` return `false` (not `undefined`). `server.ts` then logs `webhook.orphan`, writes `204`, and returns before `enqueue` / `onNote`. MR and note tests assert status 204 and zero enqueue / zero notes. |
| 4 | Remove and re-add: one hook with the current secret. | ✓ VERIFIED | Ids that leave the Maintainer set are deleted from `synced`. A later pass with `synced === false` and an existing URL match sends `update` with `deps.spec`. `main.ts` puts `config.gitlab.webhookSecret` in that spec. `hookBody` sends `token`. Restart starts from `new Set()`, so every project is rewritten once. |
| 5 | With the flag off, no GitLab hook API call is made. | ✓ VERIFIED | `readAutoWebhookSettings` returns `undefined` for unset, empty, `false`, `0`, and `off`. `new GitLabHookAdmin` and `runHookReconciler` sit inside `if (autoWebhook)` inside `if (role === 'api')`. The `isMember` option is spread only in that same branch. No other role references `GitLabHookAdmin`. |
| 6 | `decideHookActions` is pure and returns create when no hook has Mira's URL, update when settings drift or the project is not synced, and delete for every duplicate except the lowest id. | ✓ VERIFIED | `decide-hook.ts` filters `hook.url === input.url`, sorts by id, keeps the first, updates when `!synced` or flags drift, deletes the rest. Tests cover foreign URL, trailing slash, each drifted flag, lowest id `4` kept, and no input mutation. |
| 7 | `reconcileOnce` lists Guest and Maintainer projects, refreshes the membership cache, drops synced ids that left the Maintainer set, isolates per-project failures, and logs `hooks.reconcile` counts. | ✓ VERIFIED | Order is `listProjects(10)` then `listProjects(40)` before any hook call. `replace` uses the Guest list. A 403 on project 1 still creates the hook on project 2 and logs `hooks.reconcile.project_failed`. The info log carries `projects`, `created`, `updated`, `deleted`, `unchanged`, `failed`. |
| 8 | A failed project listing logs `hooks.reconcile.list_failed`, returns `undefined`, and leaves membership and synced unchanged. | ✓ VERIFIED | `reconcile.test.ts`: `failListing` returns `undefined`, warn `error: 'gitlab down'`, prior `isMember('a/b')` stays true, `synced` still has `4`, no `hooks:` call. |
| 9 | `src/core/onboarding` imports nothing from `src/adapters`. | ✓ VERIFIED | Search for `adapters/` under `src/core/onboarding` has no matches. Imports are ports, `CoreLogger`, and sibling modules. |
| 10 | `GitLabClient.delete` sends DELETE with the `PRIVATE-TOKEN` header and throws `GitLabApiError` on non-2xx. | ✓ VERIFIED | `client.ts` `#request` sets `PRIVATE-TOKEN` and throws `GitLabApiError` when `!response.ok`. `delete` uses method `DELETE`. Tests: 204 resolves, 404 rejects with `status === 404`. |
| 11 | `GitLabHookAdmin` lists non-archived member projects with `min_access_level`, lists hooks, and creates/updates hooks with `push_events` false, merge request and note events true, SSL verification true, and the token. | ✓ VERIFIED | `hooks.ts` query: `membership`, `min_access_level`, `archived: false`, `simple: true`. `hookBody` matches the spec. Tests assert the query, pagination via `x-next-page`, field mapping, POST and PUT bodies, and DELETE path. `getAll` follows `x-next-page`. |
| 12 | No network in tests: a fake fetch records every call. | ✓ VERIFIED | `client.test.ts` and `hooks.test.ts` inject `makeRecorder`. Phase tests passed without a GitLab host. |
| 13 | `readAutoWebhookSettings` returns `undefined` when `MIRA_AUTO_WEBHOOK` is off and throws on an invalid on-configuration (bad flag, missing or relative `MIRA_PUBLIC_URL`, empty `GITLAB_WEBHOOK_SECRET`). | ✓ VERIFIED | `auto-webhook.ts` plus nine tests: off without a public URL, `yes` throws, missing / schemeless / `ftp` URL throws, empty secret throws, default interval `300000`. Exported from `src/config/index.ts` and called from `main.ts`. |
| 14 | The webhook server answers 204 and logs `webhook.orphan` when `isMember` returns false, for MR and note events; `undefined` and `true` behave as before. | ✓ VERIFIED | Check is after the token check and `parseWebhookEvent`. False → info log, `204`, return. Unknown membership and a matching member → `202` and one job. A bad token with `isMember` false is still `401`. |
| 15 | `main.ts` starts `runHookReconciler` and passes `isMember` only in the `api` role and only when the feature is on. | ✓ VERIFIED | Both uses are inside `if (role === 'api')` and `if (autoWebhook)`. `state.synced` is a new `Set` per process. Shutdown uses `controller.signal`. |
| 16 | records auto-webhook by membership reconcile with the rejected alternatives. | ✓ VERIFIED | The decision record was removed when the ADR log was cleared on 2026-12-19. |
| 17 | Reference docs list `MIRA_AUTO_WEBHOOK`, `MIRA_PUBLIC_URL`, `MIRA_HOOK_RECONCILE_MS`, the new log events, and the `ProjectHookAdmin` port. | ✓ VERIFIED | Rows in `environment.md`, `deployment.md`, and `tech-stack.md`. `observability.md` lists `hooks.reconcile.start`, `hooks.reconcile`, `list_failed`, `project_failed`, `failed`, and `webhook.orphan`. `ports.md` lists the five methods and `GitLabHookAdmin`. `triggers.md` has `## Auto-webhook (optional)` linking. Memory bank: `architecture.md`, `codebase-map.md`, `integrations.md`. |
| 18 | The env templates show the feature off by default. | ✓ VERIFIED | `.env.example` sets `MIRA_AUTO_WEBHOOK=false` and comments the URL and interval. `scripts/app/gen-secrets.sh` writes `MIRA_AUTO_WEBHOOK=false` and a commented `MIRA_PUBLIC_URL`. |
| 19 | Polling docs are not removed in this phase (Phase 6 does that). | ✓ VERIFIED | `triggers.md` still has Option A — Polling and `ROLE=poller`. status is still Accepted. |

**Score:** 19/19 truths verified

### Deferred Items

| # | Item | Addressed In | Evidence |
| --- | --- | --- | --- |
| 1 | superseded; `policy-config.md` and polling docs updated for poller removal | Phase 6 | Phase 6 goal and success criteria; DOC-01 is phases 5 and 6; 05-04 keeps polling docs on purpose |

### Required Artifacts

| Artifact | Expected | Status | Details |
| -------- | -------- | ------ | ------- |
| `src/core/ports/index.ts` | `ProjectHookAdmin`, access constants | ✓ VERIFIED | `GUEST_ACCESS = 10`, `MAINTAINER_ACCESS = 40`, `ProjectRef`, `ProjectHook`, `HookSpec`, `ProjectHookAdmin` |
| `src/core/onboarding/decide-hook.ts` | Pure create/update/delete | ✓ VERIFIED | Substantive; called by `reconcileOnce` |
| `src/core/onboarding/membership.ts` | Member cache, fail-open | ✓ VERIFIED | `undefined` until `replace`; keys are id and path |
| `src/core/onboarding/reconcile.ts` | One pass | ✓ VERIFIED | Isolated per project; logs counts |
| `src/core/onboarding/run-reconcile.ts` | Interval loop until abort | ✓ VERIFIED | Started from `main.ts` |
| `src/core/onboarding/index.ts` | Barrel | ✓ VERIFIED | Re-exports the four modules |
| `src/adapters/vcs/gitlab/client.ts` | `DELETE` | ✓ VERIFIED | Token header and `GitLabApiError` |
| `src/adapters/vcs/gitlab/hooks.ts` | `GitLabHookAdmin` | ✓ VERIFIED | Exported from `gitlab/index.ts`; constructed only when the feature is on |
| `src/config/auto-webhook.ts` | Flag, URL, interval | ✓ VERIFIED | Wired through `config/index.ts` into `main.ts` |
| `src/entrypoints/api/server.ts` | Orphan drop | ✓ VERIFIED | `isMember` optional; `204` before enqueue |
| `src/entrypoints/main.ts` | `api`-only reconcile | ✓ VERIFIED | Flag off skips the client and the callback |
| The decision record was removed when the ADR log was cleared on 2026-12-19. | ADR with rejected options | ✓ VERIFIED | Four alternatives |
| `.env.example`, `scripts/app/gen-secrets.sh` | Default off | ✓ VERIFIED | `MIRA_AUTO_WEBHOOK=false` |

### Key Link Verification

| From | To | Via | Status | Details |
| ---- | --- | --- | ------ | ------- |
| `reconcileOnce` | `decideHookActions` | direct call | ✓ WIRED | Graph edge `calls`; actions drive create/update/delete |
| `runHookReconciler` | `reconcileOnce` | loop body | ✓ WIRED | Unexpected throw logs `hooks.reconcile.failed` and the loop continues |
| `main.ts` (`api`, flag on) | `GitLabHookAdmin` | `runHookReconciler` deps | ✓ WIRED | Same `gitlabClient`; spec URL and webhook secret |
| `reconcileOnce` | `MembershipCache` | `replace(Guest list)` | ✓ WIRED | `isMember` read by the server callback |
| `server.ts` | queue / `onNote` | skipped when orphan | ✓ WIRED | `return` before `enqueue` and `onNote` |
| `GitLabHookAdmin` | GitLab REST | `getAll` / `post` / `put` / `delete` | ✓ WIRED | Fake fetch records the verb, path, query, and body |

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Produces Real Data | Status |
| -------- | ------------- | ------ | ------------------ | ------ |
| `MembershipCache` | `#keys` | `listProjects(GUEST_ACCESS)` → `replace` | Yes — id and `path_with_namespace` from the listing; empty only after a successful empty list | ✓ FLOWING |
| `server.ts` orphan gate | `event.projectId` | `projectIdOf`: `path_with_namespace`, else numeric id | Yes — same keys the cache stores. `false` drops; `undefined` (no listing yet, or flag off so the callback is absent) accepts | ✓ FLOWING |
| `GitLabHookAdmin` | hook body | `HookSpec` from `main.ts` (`hookUrl`, `webhookSecret`) | Yes — token and URL are the operator settings, not constants inside the adapter | ✓ FLOWING |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
| -------- | ------- | ------ | ------ |
| Hook decision, reconcile, GitLab client/admin, settings, ingress | `node --test` on the eight phase test files | 66 pass, 0 fail | ✓ PASS |
| Full suite | reported by the orchestrator (`npm test`: 1025 pass, 1 skip, 0 fail) | not re-run here | — |

### Probe Execution

No probe scripts are declared for this phase. Step 7c skipped.

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
| ----------- | ----------- | ----------- | ------ | -------- |
| HOOK-01 | 05-03 | Off unless flag and public URL; off means no hook writes and other behavior unchanged | ✓ SATISFIED | Truths 5, 13, 15. Absent `isMember` keeps the previous `202` path |
| HOOK-02 | 05-01, 05-02 | Within one interval, one Mira hook: URL, MR and note events, secret, SSL | ✓ SATISFIED | Truths 1, 11. `min_access_level=40` covers Maintainer and Owner |
| HOOK-03 | 05-01, 05-02 | Identify by URL; update an existing hook instead of creating a second | ✓ SATISFIED | Truths 2, 6 |
| HOOK-04 | 05-01, 05-02 | Idempotent pass; duplicates deleted, lowest id kept | ✓ SATISFIED | Truth 6; unsynced keeper is updated and extras deleted |
| HOOK-05 | 05-01 | One project failure is logged and does not stop the others; unreachable GitLab does not crash the role | ✓ SATISFIED | Truths 7, 8. Loop test: non-Error listing failure stays inside the pass |
| HOOK-06 | 05-03 | Orphan event is 2xx, not enqueued, logged `webhook.orphan` | ✓ SATISFIED | Truths 3, 14 |
| HOOK-07 | 05-01 | Each pass logs created, updated, unchanged, failed | ✓ SATISFIED | `hooks.reconcile` also includes `projects` and `deleted`. An aborted listing logs `list_failed` instead, as the spec requires |
| HOOK-08 | 05-01 | Leave and return rewrites the current secret on the existing URL; restart rewrites too | ✓ SATISFIED | Truth 4 |
| DOC-01 | 05-04 | New ADR for auto-webhook; superseded; triggers, policy, env, deploy, memory bank match the code | Phase 5 slice satisfied; remainder deferred | Truths 16–19., env, deploy, observability, ports, triggers section, and the memory bank match this phase. and polling/`policy-config.md` stay for Phase 6. Traceability still says Pending, which matches the split |

No phase-5 requirement id is missing from the plans. POLL-01 and POLL-02 are Phase 6 only.

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
| ---- | ---- | ------- | -------- | ------ |
| The decision record was removed when the ADR log was cleared on 2026-12-19. | header | No `## References` section (`adr.mdc` lists one). Context links are in the header. The plan forbade extra sections. | ℹ️ Info | Does not weaken the decision or the alternatives table |

No `TBD`, `FIXME`, or `XXX` in the phase source files. `return undefined` on a failed listing is the specified abort, not a stub.

### Residual Risk

Code review `05-REVIEW.md` is `issues_found` (0 critical, 6 warnings). None of them breaks a must-have. The implementation matches the spec's narrower contract (exact URL match, positive-integer interval, empty secret means `''`, `looksRight` ignores GitLab disable fields).

| Id | Risk | Why it is not a goal failure |
| --- | --- | --- |
| WR-01 | `MIRA_PUBLIC_URL` with a query, fragment, or userinfo is concatenated, then logged at `hooks.reconcile.start` | Must-have requires an absolute http(s) URL. Those values still parse as http(s). Stricter rejection is not in the spec |
| WR-02 | A renamed or trailing-slash URL leaves the old hook | Spec and `decide-hook.test.ts` define Mira's hook as an exact URL string. A trailing slash is a foreign hook and triggers create |
| WR-03 | `MIRA_HOOK_RECONCILE_MS` above `2^31-1` becomes a 1ms timer in Node | Spec accepts any positive integer and only substitutes the default for missing or invalid values |
| WR-04 | A hook GitLab has permanently disabled stays `unchanged` | `looksRight` is the four flags in the spec. `alert_status` is out of this phase |
| WR-05 | Invalid settings throw after Rabbit and Postgres are open; `main` sets `exitCode` and does not `process.exit` | `readAutoWebhookSettings` does throw, and the server is not started. Process teardown is outside the must-have |
| WR-06 | A whitespace-only webhook secret passes `=== ''` | The must-have and the spec say empty string |
| Live | No throwaway GitLab project, so create/update/delete was not observed on a real project | Plan task 4 is optional. Unit tests cover the same rules. The goal can be claimed without that run |

### Human Verification Required

None. The skipped live check is residual risk above, not an open human gate.

### Gaps Summary

No gaps. The phase goal is achieved: Maintainer membership is the signal that creates or repairs one Mira hook, and leaving the member set makes later events `204` and ignored. Phase 6 still owns poller removal and the rest of DOC-01.

---

_Verified: 2026-12-18T12:50:00Z_
_Verifier: Grok (gsd-verifier)_
