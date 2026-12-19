---
phase: 06-remove-poller
verified: 2026-12-18T13:25:00Z
status: passed
score: 11/11 must-haves verified
overrides_applied: 0
---

# Phase 6: Remove the poller — Verification Report

**Phase Goal:** the poller role and `discovery` are gone. Breaking: commits carry `BREAKING CHANGE` footers.
**Verified:** 2026-12-18T13:25:00Z
**Status:** passed
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
| --- | --- | --- | --- |
| 1 | `ROLE=poller` fails at startup with a clear error. | ✓ VERIFIED | `parseRole` throws `ROLE=poller was removed: reviews start from webhooks (see MIRA_AUTO_WEBHOOK).` `main` calls `parseRole` before any other work. `role.test.ts` asserts that exact message. Spot-check: 4 role tests passed. |
| 2 | The poller entrypoint, `VcsMrLister`, `MrSummary`, `listOpenMergeRequests`, `POLL_INTERVAL_MS`, and the orchestrator `handled` set are gone. | ✓ VERIFIED | `src/entrypoints/poller/` is absent on disk. `rg` over `src`, `deploy`, `scripts`, and `.env.example` hits only the removal error in `role.ts` and `role.test.ts`. `GitLabReader implements VcsReader`. `main.ts` has no `handled`, `onCiMayChange`, or poll helpers. `typecheck` exits 0. |
| 3 | Every core role requires `MIRA_STORE=postgres` and opens the worker bridge. | ✓ VERIFIED | After `createStore`, `main.ts` throws `ROLE=${role} requires MIRA_STORE=postgres` for any non-postgres mode. `openWorkerBridge` is unconditional; there is no poller branch that skips it. |
| 4 | No compose file defines a poller service. | ✓ VERIFIED | `deploy/docker-compose.dev.yml` and `deploy/docker-compose.prod.yml` services are postgres, rabbitmq, api, orchestrator, and worker. `rg -i poller` on `deploy`, `scripts`, and `.env.example` is empty. |
| 5 | `PolicyConfig` has no `discovery` field and `ExplicitDiscovery` is gone. | ✓ VERIFIED | `PolicyConfig` is `defaults` + `projects` only. `rg ExplicitDiscovery` over `src` and `docs` is empty. |
| 6 | A policy file with `discovery` fails at load and names the key. | ✓ VERIFIED | `parsePolicyRoot` calls `fail('config.discovery', 'removed; delete this key ...')` when the root owns the key, for any value. The test covers `null`, `false`, `0`, `''`, `{}`, and `{ mode: explicit, projects: [] }`. Spot-check passed. |
| 7 | The policy harness writes YAML without `discovery`, and `main.ts` no longer tracks discovery projects. | ✓ VERIFIED | `serializePolicyConfig` stringifies only `defaults` and `projects`. Operator MCP text is `defaults, projects`. `loadPolicy` returns built-in defaults with no discovery list. `rg discovery src/entrypoints/main.ts` is empty. `createHarnessEditor(livePolicy, reloadProfiles)` has no project-list parameter. |
| 8 | Polling was marked superseded and the body was left unchanged at the time. | ✓ VERIFIED | The decision record was removed when the ADR log was cleared on 2026-12-19. |
| 9 | Living docs list two core roles and describe webhooks (hand-made or auto) and ChatOps as the triggers. Docs and the memory bank do not describe polling as a current trigger. | ✓ VERIFIED | `triggers.md` deletes option A, says polling was removed in v1.1, and keeps webhook (`ROLE=api`) and ChatOps. Memory bank `project-brief.md` trigger row matches. Role lists in environment, deployment, onboarding, local-development, and `docs/_ai` are `api` and `orchestrator`. |
| 10 | No living doc documents `POLL_INTERVAL_MS`, a usable `ROLE=poller`, or a policy `discovery` section, except sentences that say they were removed or rejected. | ✓ VERIFIED | Every living `poller` hit says the poller was removed or rejected. No `POLL_INTERVAL` and no `discovery.projects`. `policy-config.md` states the rejection message. |
| 11 | Commits that break configs carry a `BREAKING CHANGE` footer. | ✓ VERIFIED | `e6797f2` `feat(core)!: remove the poller role` footer: `BREAKING CHANGE: ROLE=poller fails at startup. POLL_INTERVAL_MS is ignored.` `0acb07f` `feat(policy)!: remove discovery from the policy config` footer: `BREAKING CHANGE: a policy file with a top-level discovery key is rejected.` |

**Score:** 11/11 truths verified

### Required Artifacts

| Artifact | Expected | Status | Details |
| -------- | -------- | ------ | ------- |
| `src/entrypoints/role.ts` | `Role = 'api' \| 'orchestrator'` and the dedicated poller error | ✓ VERIFIED | Substantive switch; wired from `main` via `parseRole`. |
| `src/entrypoints/poller/` | Deleted | ✓ VERIFIED | Directory does not exist. A stale index still names the old files; the filesystem does not. |
| `src/entrypoints/main.ts` | No handled set, no poller branch, bridge always opened, no `onCiMayChange` | ✓ VERIFIED | `onWaiting` still arms `CI_RETRY_MS` and enqueues that job. Matches `06-SPEC.md`. |
| `src/core/ports/index.ts` | No `VcsMrLister` / `MrSummary` | ✓ VERIFIED | Queue comment says triggers are webhook and ChatOps. |
| `src/adapters/vcs/gitlab/reader.ts` | `implements VcsReader` only | ✓ VERIFIED | No `listOpenMergeRequests`. |
| `src/core/orchestrator/pipeline.ts` | Optional `onCiMayChange` kept | ✓ VERIFIED | Hook remains optional; doc comment no longer mentions the poller `handled` set. Tests still pass the hook. |
| `src/config/policy-config.ts` | Loud `discovery` rejection | ✓ VERIFIED | `Object.hasOwn(root, 'discovery')` then `fail`. |
| `src/core/policy/types.ts` | `PolicyConfig` without `discovery` | ✓ VERIFIED | Two fields only. |
| `src/adapters/operator/policy-harness.ts` | YAML without `discovery` | ✓ VERIFIED | Serializer writes `defaults` and `projects`. |
| `deploy/docker-compose.*.yml` | No poller service | ✓ VERIFIED | Service keys listed above. |
| The decision record was removed when the ADR log was cleared on 2026-12-19. | Superseded header, body frozen | ✓ VERIFIED | Diff is the header only. |

### Key Link Verification

| From | To | Via | Status | Details |
| ---- | --- | --- | ------ | ------- |
| `main.ts` | `parseRole` | startup | WIRED | `const role = parseRole(process.env['ROLE'])` before store, queue, or bridge. |
| `main.ts` | `openWorkerBridge` | unconditional await | WIRED | No role skips the bridge. |
| `main.ts` `onWaiting` | `queue.enqueue` | `setTimeout` of `CI_RETRY_MS` | WIRED | Callback receives the waiting job and enqueues that job. |
| `main.ts` | `onCiMayChange` | composition root | WIRED (absent on purpose) | Not passed. Spec: the optional hook stays in `pipeline.ts` only. |
| `parsePolicyConfig` | `fail('config.discovery', ...)` | `Object.hasOwn` | WIRED | Any present key fails, including falsy values. |
| `serializePolicyConfig` | policy YAML | `stringify({ defaults, projects })` | WIRED | Round-trip in the harness parses the same shape. |
| decision link | withdrawn record | markdown link | WIRED | The decision record was removed when the ADR log was cleared on 2026-12-19. |

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Produces Real Data | Status |
| -------- | ------------- | ------ | ------------------ | ------ |
| `main.ts` `onWaiting` | `job: ReviewJob` | pipeline wait path | Yes — the same job is enqueued after `CI_RETRY_MS` | ✓ FLOWING |
| `parsePolicyConfig` | policy root | YAML text | Yes — `discovery` is rejected; `defaults` / `projects` are parsed | ✓ FLOWING |
| `parseRole` | `ROLE` | `process.env` | Yes — `api` and `orchestrator` return; `poller` throws | ✓ FLOWING |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
| -------- | ------- | ------ | ------ |
| `ROLE=poller` throws the dedicated message; api and orchestrator still parse | `node --test src/entrypoints/role.test.ts` | 4 pass, 0 fail | ✓ PASS |
| `discovery` rejected for six values; a document without the key loads | `node --test src/core/policy/policy.test.ts` | 7 pass, 0 fail | ✓ PASS |
| Deleted symbols leave the tree compiling | `npm run typecheck` | exit 0 | ✓ PASS |
| Full suite (reported by the executor, not re-run here) | `npm test` | 1019 pass, 1 skip, 0 fail | ✓ PASS |

### Probe Execution

| Probe | Command | Result | Status |
| ----- | ------- | ------ | ------ |
| — | — | No probe scripts declared in the phase plans or summaries | SKIPPED |

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
| ----------- | ----------- | ----------- | ------ | -------- |
| POLL-01 | 06-01 | `ROLE=poller` rejected like `ROLE=worker`. Poller entrypoint, compose services, and `VcsMrLister` removed. | ✓ SATISFIED | Truths 1–4. Reconcile loop from phase 5 remains (`runHookReconciler` in the api branch). |
| POLL-02 | 06-02 | `discovery` removed. A file that still has it fails and names the key. Harness and operator MCP neither read nor write it. | ✓ SATISFIED | Truths 5–7. |
| DOC-01 | 06-03 (also phase 5) | `triggers.md`, `policy-config.md`, `environment.md`, deploy docs, and the memory bank match the code. | ✓ SATISFIED | Truths 8–10. One stale port name in `docs/_ai/architecture.md` is advisory below; it does not restore the poller or a discovery section. |

Plans declare POLL-01, POLL-02, and DOC-01. `REQUIREMENTS.md` maps those same three IDs to phase 6. No orphaned phase-6 IDs.

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
| ---- | ---- | ------- | -------- | ------ |
| `src/entrypoints/main.ts` | 180–186 | Postgres guard runs after `createStore` (review WR-01) | ℹ️ Info | Advisory. The role still throws unless `MIRA_STORE=postgres`. The guard is after the store open, which the plan left in place. Not a must-have miss. |
| `docs/04-architecture/presence-and-ci-wait.md` | 63 | Says the orchestrator re-enqueues on red/timeout after `CI_RETRY_MS` (review CR-01) | ℹ️ Info | Spec wins: `onWaiting` keeps the CI-wait timer; `main.ts` does not pass `onCiMayChange`. Scored only against the doc must-haves. Those must-haves do not require this sentence, and the sentence does not bring the poller back. |
| `docs/04-architecture/review-pipeline.md` | 156 | “A repeat webhook/poll” (review IN-02) | ℹ️ Info | Advisory. Trigger docs say polling was removed. |
| `docs/04-architecture/triggers.md` | 169–182 | Queue diagram has no webhook or ChatOps edge (review IN-01) | ℹ️ Info | Advisory. The prose above the diagram names both triggers. |
| `docs/_ai/architecture.md` | 27 | Ports digest still names `VcsMrLister` | ℹ️ Info | Advisory. The symbol is gone from `src`. The same file’s role section is `api` / `orchestrator`. `TriggerKind` still includes `poll` in `src/contracts/worker/context.ts`, so the `poll` token on line 56 matches the contract, not a live poller. |

No `TBD`, `FIXME`, or `XXX` markers in the phase’s code files.

### Human Verification Required

None. Startup rejection, policy rejection, compose services, and the composition-root wiring are checked in code and by the spot-checks above.

### Gaps Summary

No gaps. The poller role, its entrypoint, its compose service, `POLL_INTERVAL_MS`, `VcsMrLister`, and policy `discovery` are gone. A leftover `discovery` key or `ROLE=poller` fails with the specified message. The two breaking commits carry `BREAKING CHANGE` footers.

Code review CR-01 is not a phase failure. `06-SPEC.md` removes the orchestrator `handled` set, keeps the CI retry timer on `onWaiting`, and stops `main.ts` from passing `onCiMayChange` while leaving the hook optional in `pipeline.ts`. The code matches that decision. The living-doc sentence that still says the orchestrator re-enqueues on red/timeout does not fail a doc must-have.

---

_Verified: 2026-12-18T13:25:00Z_
_Verifier: Claude (gsd-verifier)_
