---
workstream: worker
created: 2026-12-15
gsd_state_version: 1.0
milestone: v1.0
milestone_name: worker
current_phase: 7
current_plan: 2
status: in_progress
stopped_at: Plan 07-02 closed as-is on 2026-12-18. Soak, reply, describe, and the image-tag drill were not run.
last_updated: "2026-12-18T10:05:00Z"
last_activity: 2026-12-18
progress:
  total_phases: 11
  completed_phases: 6
  total_plans: 29
  completed_plans: 21
  percent: 72
---

# Project State

## Current Position

Phase: 7
Plan: 07-02 — closed as-is
**Status:** in progress
**Current Phase:** 7
**Last Activity:** 2026-12-18
**Last Activity Description:** Plan 07-02 closed on the 06-05 dev-stack review. The soak, reply, describe, and the image-tag drill were not run.

## Progress

**Phases Complete:** 6 / 11
**Current Plan:** Phase 7 plan 07-02 is closed as-is.

## Accumulated Context

### Decisions

- 2026-12-16: `core` publishes; the worker returns results over RabbitMQ and has no GitLab write token.
- 2026-12-16: The worker checks out the repository read-only by SHA. The canonical diff comes from that checkout using `diffRefs` sent by `core`.
- 2026-12-16: SDK order: `openai` (parity), then `@cursor/sdk`, `@anthropic-ai/sdk`, `@opencode/sdk`.
- 2026-12-16: Typed delivery: harvest the envelope codec, route catalog, confirm helper, and retry rules; delete the rest in the `core` workstream.
- 2026-12-16: Layout: `src/worker/` and `src/contracts/` in the same package.
- 2026-12-16: Removal from core is planned in the `core` workstream and starts after Phase 7.
- 2026-12-16: OD-1: core keeps fingerprinting `prompts/` and `profiles/`; the worker echoes `promptRevision`.
- 2026-12-16: OD-2: delayed retry and expiry through `worker_command.due_at` and a sweeper in `orchestrator`.
- 2026-12-16: No intake union: `api` dispatches note commands directly; the intake queue keeps `ReviewJob`.
- 2026-12-16: A failed command publish leaves the ledger row `dispatched`; the sweeper retries it (the legacy queue `nack` drops jobs).
- 2026-12-16: One child-process env scrub (`src/entrypoints/worker/child-env.ts`) for every provider, shipped in plan 03-05.
- 2026-12-16: Phase 7 abandons open commands on an `inline` start, so a rollback strands nothing.
- 2026-12-16: Shared review types live in `src/contracts/worker` and are re-exported from core domain and policy.
- 2026-12-16: `mira/layer-boundaries` is an error. `src/contracts` may import only `node:` built-ins.
- 2026-12-16: A handler registry write goes through a Record cast because a mapped write of a union kind collapses to `never`.
- 2026-12-16: `redactMessage` leaves a run of one repeated character for the 400-character cap. Lowercase hex commit SHAs stay intact.
- 2026-12-16: `SecretSource` reads on every call. `NAME_FILE` wins over `NAME`. A missing file error includes the env label.
- 2026-12-16: `runLlmContractSuite` registers the nine scenarios. The first in-repo driver is the openai adapter in plan 03-02.
- 2026-12-16: `WorkerConfig` replaces `WorkerTransportConfig`. Optional fields are omitted when unset. Anthropic does not get a base URL default in config.
- 2026-12-16: `main` copies `process.env`, builds providers from that snapshot, then `scrubProcessEnv` before the loop. The log records names only.
- 2026-12-16: `disabledLlm` and `disabledWorkspaces` stay exported for the Rabbit integration test. `main.ts` uses the factories.
- 2026-12-16: Worker review units use flat `mrIid` and `headSha`. `PromptMrView` lives in `src/worker/shared/render-template.ts`.
- 2026-12-16: Copied review tests import the concrete module. The worker review folder has no barrel.
- 2026-12-16: The sqlite fingerprint comparison was not copied. Worker code cannot import adapters.
- 2026-12-16: Prompt parity tests live in `src/entrypoints/parity` because worker code cannot import the legacy renderer.
- 2026-12-16: CI placeholder text stays in the review prompt module. Shared helpers cover MR values, the thread, usage, and guidance revision.
- 2026-12-16: `FsPromptCatalog` reads both prompt files once. A blank profile name returns undefined without calling the lookup.
- 2026-12-16: `createReviewHandler` retries invalid JSON once, does not retry `LlmError`, and rethrows when the deadline signal is aborted.
- 2026-12-16: The worker process loads the filesystem prompt catalog and registers the review handler. `emptyPrompts` is gone.
- 2026-12-16: Golden review parity lives in `src/entrypoints/parity`. Four cases `deepEqual` the legacy `ReviewResult` and the request count.
- 2026-12-16: `runAssistant` renders the assistant template through `formatThread` and `mrValues`, makes one text call, and trims the reply. `LlmError` is not caught.
- 2026-12-16: Assistant tools use the same usable-catalog rule as review. `workspaceDir` is set when the runner capability is on.
- 2026-12-16: `createDescribeHandler` unwraps a markdown fence. Empty trimmed text and an empty unwrapped body are permanent output failures. Registration waits for 05-02.
- 2026-12-16: CI status and failure text lives in `src/worker/shared/ci-text.ts`. The review prompt calls those helpers. The strings are unchanged.
- 2026-12-16: `formatCiSection` is empty when `payload.ci` is missing. A present snapshot is appended between the diff and the rules.
- 2026-12-16: `createReplyHandler` returns the trimmed body. Empty text is a permanent output failure. Core still adds `REPLY_MARKER`.
- 2026-12-16: The worker registers review, describe, and reply. `worker.started` logs those three kinds.
- 2026-12-16: `VcsReader.getDiffRefs` returns contract `DiffRefs`. GitLab `MrDiffRefs` is that type.
- 2026-12-16: `readExecutionSettings` defaults to `inline`. Invalid mode, route, and integer values throw. An empty project list applies the mode to every project.
- 2026-12-16: `buildCommand` returns `validateCommand` output. `createRouteSelector` omits unset hint fields so `exactOptionalPropertyTypes` stays satisfied.
- 2026-12-16: Memory and Postgres command ledgers share one 16-row contract. Finish and retry update a row only from `dispatched` with the same attempt.
- 2026-12-16: The Postgres contract run deletes only that run's ids before each row so an earlier retry-wait row cannot fill `claimDue`.
- 2026-12-16: Worker mode returns before checkout. Shadow always runs inline. A shadow dispatch failure is logged and does not fail the review. An assistant bus failure stays dispatched so the note is not answered twice.
- 2026-12-16: A review result, including the unavailable note, is published before finish. A GitLab error leaves the row dispatched. Shadow rows never publish. An undecodable result is acked.
- 2026-12-16: The recorded dev-stack review path is DeepSeek with `MIRA_PUBLISHER=gitlab`. Reply, describe, lost-result retry, shadow, and inline-unset were not run.
- 2026-12-16: Pending review job keys are stored as base64url. Postgres text rejects a NUL (`SQLSTATE 22021`).
- 2026-12-16: `globalAbandon` defaults to true. The shared Postgres contract sets it false and skips rows 17–19.
- 2026-12-16: An inline orchestrator start with `MIRA_STORE=postgres` abandons open commands before `runWorker`. A failure is logged and does not block startup.
- 2026-12-16: A failed review requeue is logged as `worker.abandon_requeue_failed` and the loop continues. `requeued: true` is logged only after enqueue succeeds.
- 2026-12-16: Runbook gates G1–G6 and S0–S5 keep the spec defaults, marked pending the 07-02 decision.
- 2026-12-18: Core always dispatches to the worker. `rejectRetiredExecution` throws unless `MIRA_EXECUTION` is unset or `worker`. `rejectProjectList` throws when `MIRA_EXECUTION_PROJECTS` lists any project. Shadow compare is not a live mode. Rollback is the previous worker image tag, not an env flip to `inline`. Plan 07-02 was closed as-is on the 06-05 dev-stack review. The soak, reply, describe, and the image-tag drill were not run.

### Blockers/Concerns

- Unrelated uncommitted lint-tooling changes in the working tree; start each plan from a clean tree.
- `GitWorkspaceProvider` still calls `gitEnv(process.env, ...)` on every git command. Allowlisted keys survive the scrub and the token comes from the startup secret. Phase 8 Task 0 stops on this per-call read until the provider takes an injected env.
- First boot of api and orchestrator can race `CREATE TYPE`. A second start succeeds.
- RabbitMQ can accept connections after its healthcheck. `node --watch` does not retry a fatal start, so the process must be restarted.
- One DeepSeek review hit `gitlab.publish.inline_fallback` HTTP 400 on `app/config/currency_mentions/catalog.json`. The summary note was still posted.

## Session Continuity

**Stopped At:** Plan 07-02 closed as-is on 2026-12-18. The recorded evidence is the 06-05 review.
**Resume File:** `.planning/workstreams/worker/phases/07-cutover/07-02-SUMMARY.md`
