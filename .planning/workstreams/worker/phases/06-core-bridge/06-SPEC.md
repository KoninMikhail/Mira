# Phase 6 spec: core bridge and shadow mode

**Requirements:** BRG-01, BRG-02, BRG-03, OPS-01 · **Depends on:** Phases 4 and 5 · **Changes live behavior:** only when `MIRA_EXECUTION` ≠ `inline`

## Goal

`core` can send `review`, `describe`, and `reply` to the worker, process the
results (publish, retry, expire), and run the worker in shadow next to the
inline path — all selected by configuration, with `inline` as the default.

## Decisions taken in this spec

- **OD-1:** `core` keeps computing the guidance fingerprint from `prompts/` and `profiles/` for the idempotency key (both images ship them).
  The worker echoes `promptRevision`; `core` logs `worker.prompt_revision_mismatch` (warn) when the result's revision differs from
  the guidance part of the review key. No behavior depends on it.
- **OD-2:** delayed retries and lost-result handling use the `worker_command` table (`due_at`, `deadline_at`) and a sweeper in the `orchestrator` role.
- **Intake simplification:** the roadmap planned a versioned intake union. It is not needed: `api` dispatches `describe`/`reply` commands
  directly through the same dispatcher (it already has GitLab read access and the DB), and the review pipeline dispatches `review` in the
  `orchestrator`. The `ReviewJob` queue is unchanged.
- **Head check applies to `review` only.** A reply or description rewrite is still useful after a new push; a review of an old SHA is not.
- **Worker mode needs Postgres.** `MIRA_EXECUTION` ≠ `inline` with `MIRA_STORE` ≠ `postgres` fails at startup.
- **Thread building stays where it is** (`handleMrNote` already loads the discussion through `VcsWriter.getDiscussion`). No port move.

## Behavior

### Dispatcher (`createDispatcher`)

`dispatch(request)`:

1. `ledger.get(commandId)` exists → `'duplicate'`.
2. `refs = await reader.getDiffRefs(projectId, mrIid)`; `undefined` → log `dispatch.no_diff_refs`, return `'no-diff-refs'`.
3. `expectedHeadSha` set and `!== refs.headSha` → log `dispatch.stale_head`, return `'stale-head'`.
4. `mr = await reader.getMrContext(projectId, mrIid)`.
5. `{ route, model } = selectRoute(projectId, policy)`.
6. `command = buildCommand({ kind, commandId, attempt: 1, now: clock.now(), deadlineMs: deadlineMs[kind], route, model, headSha: refs.headSha, mr, diffRefs: refs, httpUrl: httpUrlFor(projectId), policy, maxFindings, payload })`.
7. `ledger.insert(command, meta, now)` → `'exists'` → `'duplicate'` (a concurrent dispatch won).
8. `status = await bus.publish(command)`. Not `'confirmed'` → log `dispatch.bus_failed` with the status; the ledger row stays `dispatched`,
   so the sweeper will expire and retry it after `deadlineAt + grace`; return `'bus-unavailable'`.
9. Log `dispatch.sent` (`command_id`, `kind`, `route`, `model`, `attempt`); return `'dispatched'`.

`buildCommand` maps: `target = { projectId, projectPath: projectId, mrIid, headSha }`;
`repo = { httpUrl, diffRefs, sourceBranch: mr.sourceBranch, targetBranch: mr.targetBranch }`;
`mr = { title, description, changedFiles }` (no `author` today);
`policy = policySnapshot(policy, maxFindings)` = `{ locale, strictness, ignoredGlobs: [...], contextBudget: { maxChunkTokens, estimate }, maxFindings, ...(profile ? { profile } : {}) }`;
`issuedAt = now.toISOString()`, `deadlineAt = new Date(now + deadlineMs).toISOString()`. The result is passed through
`validateCommand` from contracts before return (a bug fails loudly in core, not in the worker).

### Review execution (`createReviewExecution`)

Called by the pipeline after the presence/seen checks and **before** the checkout.

`beforeInline({ job, policy, reviewKey, ci })`, `mode = modeFor(job.projectId)`:

- `inline` → `{ next: 'inline' }`.
- `worker` → `dispatch({ kind: 'review', commandId: reviewCommandId(reviewKey, job), projectId, mrIid, expectedHeadSha: job.headSha, policy,
  payload: { trigger: job.trigger, mode: 'standard', ...(ci ? { ci } : {}) }, meta: { reviewKey, trigger: job.trigger } })`:
  - `'dispatched'`, `'duplicate'`, `'stale-head'` → `{ next: 'handled' }`;
  - `'no-diff-refs'` → log `review.dispatch_fallback` and `{ next: 'inline' }` (GitLab has not computed refs yet; the legacy path still works);
  - `'bus-unavailable'` → log `warn review.dispatch_bus_failed` and `{ next: 'handled' }`. The ledger row is already `dispatched`, so the sweeper
    expires it after `deadlineAt + grace` and retries it. Throwing would not help: the legacy queue `nack` drops the job without requeue
    (`src/adapters/queue/rabbit/rabbit-queue.ts`, `nack(message, false, false)`).
- `shadow` → same dispatch with `commandId = 'shadow:' + reviewCommandId(...)` and `meta.shadow = true`, inside `try/catch`
  (any failure → log `shadow.dispatch_failed`, never thrown); return `{ next: 'inline', shadowCommandId }` only when the outcome is `'dispatched'`.

`afterInline(shadowCommandId, result)`: `ledger.recordShadow(id, 'inline', shadowSideFromReview(result), now)`; when both sides are present →
log `shadow.compare` with `compareShadow` fields. Errors are logged, never thrown.

Pipeline change (`createReviewPipeline`):

1. CI evidence is computed before the checkout: `const ci = await loadCiEvidence(deps, job, presence)` (refactor of `attachCiEvidence`; same calls, returns `CiContext | undefined`).
2. `const step = deps.execution ? await deps.execution.beforeInline({ job, policy, reviewKey, ci }) : { next: 'inline' }`.
   `handled` → log `review.dispatched` and return (no record: the result handler records later).
3. Inline path unchanged, except the context gets `ci` from step 1. After `store.record`, when `step.shadowCommandId` is set → `await deps.execution.afterInline(id, result)`.

### Assistant dispatch (`createAssistantDispatch`)

Called from `runAssistant` in `handle-note.ts` right after the `headSha === ''` check, **before** the checkout:

```
if (deps.assistantDispatch) {
  const way = await deps.assistantDispatch({ note, channel, thread, discussionId, policy: deps.resolvePolicy(note.projectId) });
  if (way === 'dispatched') return;
}
```

`createAssistantDispatch` → `mode = modeFor(note.projectId)`:

- `inline` → `'inline'`.
- `worker` → `kind = channel === 'rewrite-description' ? 'describe' : 'reply'`; `commandId = noteCommandId(kind, projectId, mrIid, note.noteId, now)`;
  payload: describe → `{ request: { role: 'user', ...(note.author ? { author } : {}), body: note.body }, thread }`;
  reply → `{ channel, ...(discussionId ? { discussionId } : {}), question: { role: 'user', author?, body: note.body }, thread }` (no `ci`);
  `meta = { ...(note.noteId !== undefined ? { noteId } : {}), ...(discussionId ? { discussionId } : {}) }`.
  Outcome `'dispatched'` or `'duplicate'` → `'dispatched'`; `'no-diff-refs'` → `'inline'`; `'bus-unavailable'` → log `assistant.dispatch_failed` and `'dispatched'`
  (do not answer twice later; the user can ask again).
- `shadow` → dispatch with `'shadow:'` prefix and `meta.shadow = true` in `try/catch`; always `'inline'`.
  The inline answer is not compared (no result object is returned from `runAssistant`); the worker result is logged with `shadowSideFromText`.

### Result handling (`createResultHandler().handle(result)`)

1. `record = ledger.get(result.commandId)`; none → log warn `result.unknown`, return `'unknown'`.
2. `record.status` terminal (`succeeded`, `failed`, `stale`, `expired`) → `'duplicate'`.
3. `record.status === 'retry-wait'` or `result.attempt !== record.attempt` → log `result.stale_attempt`, return `'stale-attempt'`.
4. **Shadow** (`record.meta.shadow`): `finish(... 'succeeded' | 'failed', failure)`; side = review success → `shadowSideFromReview(output)`,
   describe → `shadowSideFromText(description)`, reply → `shadowSideFromText(body)`, failed → `{ fingerprints: [] }` with log `shadow.worker_failed`;
   `recordShadow(id, 'worker', side)`; both sides present → log `shadow.compare`; return `'shadow-recorded'`. Never publishes.
5. **Failed outcome**, by `failure.class`:
   - `transient` or `deadline`, and `record.attempt < MAX_ATTEMPTS` → `scheduleRetry(id, attempt, now + RETRY_BACKOFF_MS[attempt - 1], failure)` → `'retry-scheduled'`;
   - `stale-input` → `finish('stale')` → `'stale-head'`;
   - otherwise (`permanent`, `invalid-command`, or retries exhausted) → `finish('failed', failure)`; then
     review → publish the unavailable result (see below) and `store.record(meta.reviewKey, result)` → `'failed-published'`;
     describe/reply → log error `assistant.failed` (`command_id`, `kind`, `code`, `message`) → `'failed-logged'` (legacy behavior: no post).
6. **Succeeded `review`**: `refs = reader.getDiffRefs(...)`; `refs && refs.headSha !== result.headSha` → `finish('stale')` → `'stale-head'`.
   Then `publisher.publish({ job: { projectId, mrIid, headSha }, result: output, freshSummary: isExplicitReview(meta.trigger ?? 'push') })`,
   `store.record(meta.reviewKey, output)`, `finish('succeeded')` → `'published'`.
   Prompt revision check (OD-1): when `meta.reviewKey.promptVersion` does not contain `result.promptRevision` → log warn `worker.prompt_revision_mismatch`.
7. **Succeeded `describe`**: `publishReplies` false → log `assistant.rewrite_description.dry_run` (description, body); true →
   `writer.updateMrDescription(projectId, mrIid, description)` then post `${REPLY_MARKER}\n\n${DESCRIPTION_UPDATED_REPLY}`
   (to `meta.discussionId` via `addDiscussionNote`, else `createNote`). `finish('succeeded')` → `'published'`.
8. **Succeeded `reply`**: body `${REPLY_MARKER}\n\n${output.body}`; dry-run log `assistant.reply.dry_run` or post as in 7. `finish('succeeded')` → `'published'`.

Publish before finish: if GitLab fails, `handle` throws, the consumer releases the message, and the redelivered result publishes again
(the publisher is idempotent through finding fingerprints and the summary marker, as for legacy re-runs). A concurrent duplicate that
loses the `finish` race has already published idempotently.

Unavailable result: `kind = unavailableKindFor(failure.code)`, `summary = pickUnavailableReviewSummary(translator, kind, Math.random, failure.message, policy.locale)`,
`result = unavailableReviewResult(summary)`, published with `freshSummary` as in 6.

`expire(record)` (sweeper): synthesizes `failure = { class: 'deadline', code: 'timeout', message: 'no worker result before the deadline' }` and runs step 5
for that record (shadow records: `finish('expired')`, log `shadow.worker_lost`). When step 5 reaches the terminal branch it uses status `'expired'` instead of `'failed'`.

### Sweeper (`sweepOnce`)

1. `claimed = ledger.claimDue(now, batch, (r) => retryCommand(r.command, now, deadlineMs[r.kind]))`; for each → `bus.publish(record.command)`;
   not confirmed → log `sweeper.publish_failed` (the row expires later and is retried again). Count `redispatched`.
2. `lost = ledger.overdue(now, graceMs, batch)`; for each → `handler.expire(record)`. Count `expired`.
3. Errors per record are logged and do not stop the loop.

`runCommandSweeper` calls `sweepOnce` every `intervalMs` until `signal` aborts.

### Result consumer (`runResultConsumer`)

Loop: `take(signal)` → `decodeResult(body)`; `ContractError` → log error `result.malformed` and `ack` (drop: a result that cannot be decoded will never decode);
`handler.handle(result)` → `ack`; throw → log error `result.handle_failed`, wait `releaseDelayMs` (1000), `release`.
Sequential (one result at a time) — results are small and GitLab writes are rate-limited anyway.

### Processes and roles

| Process | Mode `inline` | Mode `shadow` / `worker` |
| --- | --- | --- |
| `ROLE=api` | as today | + dispatcher for notes (ledger, Rabbit command publisher) |
| `ROLE=orchestrator` (legacy `worker`) | as today | + review execution, result consumer, sweeper |
| `ROLE=poller` | as today | as today |
| worker process (`MIRA_PROCESS=worker`) | not deployed | consumes the route queue |

### Topology ownership

`core` (`api` and `orchestrator`, mode ≠ `inline`) asserts the worker topology at startup for the routes
`unique([MIRA_WORKER_DEFAULT_ROUTE, ...route catalog names])`, so commands wait in durable route queues while no worker runs.
A command for a route without a queue is `unroutable` → `bus-unavailable`. The worker asserts the same topology for its own route (idempotent).

### Deploy

- `deploy/docker-compose.dev.yml`: service `worker` renamed `orchestrator` (`ROLE: orchestrator`); new service `worker` from the Phase 3 override
  (command `node --watch src/entrypoints/worker/main.ts`, no `env_file`, explicit `WORKER_*` env). Delete `deploy/docker-compose.worker.yml`.
- `deploy/entrypoint.sh`: `MIRA_PROCESS=worker` → `exec node dist/entrypoints/worker/main.js`; otherwise the current behavior with `ROLE` in `api|poller|orchestrator|worker`.
- `deploy/docker-compose.prod.yml` and `deploy/docker-compose.yml`: rename `ROLE: worker` → `ROLE: orchestrator`; add a commented `worker` service template.
- `.env.example` and `docs/03-reference/environment.md`: core variables from INTERFACES.md §8.4 and worker variables from §7.

## Out of scope

- Removing inline code (core workstream).
- Metrics for the bridge and the worker process. The metric registry is in-memory only (labels exist, but nothing exports `snapshot()`); Phase 6 relies on structured logs
  (`dispatch.*`, `result.*`, `shadow.compare`, `sweeper.*`). Metrics are a cutover follow-up (Phase 7).

## Acceptance

- Unit tests for every module above (plans 06-01..06-04), including: duplicate result, stale head, stale attempt, lost result (expire), transient retry with
  backoff 15 s then 60 s, retries exhausted → unavailable note, invalid command → unavailable note, shadow compare logged, shadow never publishes.
- Ledger contract suite green on memory; green on Postgres in the integration run.
- Dev stack (human checkpoint, plan 06-05): with `MIRA_EXECUTION=worker`, `MIRA_PUBLISHER=log`, all three kinds complete through the worker on a test MR;
  with `MIRA_EXECUTION=shadow` the log shows `shadow.compare`; `docker compose exec worker env` shows no `DATABASE_URL`, `GITLAB_TOKEN`, `LLM_API_KEY`.
- `npm run typecheck`, `npm run lint`, `npm test` green; `MIRA_EXECUTION` unset behaves exactly as before (existing tests unchanged).

## Plans

- [x] [06-01](./06-01-PLAN.md) — ports, execution settings, command building, route selection
- [x] [06-02](./06-02-PLAN.md) — command ledger (memory, Postgres, contract suite)
- [x] [06-03](./06-03-PLAN.md) — dispatcher, shadow comparison, review execution, assistant dispatch, pipeline and note hooks
- [x] [06-04](./06-04-PLAN.md) — result handler, sweeper, result consumer
- [x] [06-05](./06-05-PLAN.md) — Rabbit core side, composition root and roles, deploy and docs, dev-stack verification
