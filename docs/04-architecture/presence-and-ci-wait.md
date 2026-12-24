# Presence: Mira's greeting and waiting for required CI

This document describes Mira's **pre-review comment**: a playful ack on the MR
while required CI is still running, and a different tone once the review
actually starts. Implementation: `src/core/presence/`, `src/core/ci/presence/`,
the `VcsCiReader` port, the `GitLabCiReader` adapter; the decision point is in
`createReviewPipeline`.

> The review pipeline — [review-pipeline.md](./review-pipeline.md).
> Mira **is not** a job in GitLab CI — it only **reads** status and logs.

## Durable waits

An auto-trigger waits up to 60 seconds for a missing pipeline and up to 25 minutes
for required jobs. Mira edits the same WAIT note with progress and a `@mira review`
shortcut. Manual and ChatOps runs read available CI evidence, including failure
logs, without waiting or adding a CI suffix to their review key.

`@mira review` targets the MR, not the SHA from the note webhook, including a
closed or merged MR. If the head changed in the queue, Mira reads CI again for
the current head. Another push during preparation or a mismatch at dispatch
retries the same request within the original 30-minute diff-ref deadline. Once
dispatched, the review is pinned to its SHA: results for a superseded head are
not published. An automatic review that finishes after the MR is closed or
merged is dropped; an explicit `@mira review` still publishes.

Postgres `mr_ci_watch` holds the original job and enqueue time. Pipeline events
and MR updates wake a watch, never directly enqueue a review. For branch pipelines
without an MR IID the match is by project and SHA. The orchestrator checks due rows
every two seconds when idle. A two-minute claim lease recovers after a crash;
an event during a claim schedules another read. Fallback checks run every 30 seconds
while waiting. See [ADR 004](adr/004-durable-ci-watches.md).

### Conflicts before dispatch

A confirmed conflict (`has_conflicts` or `detailed_merge_status: conflict`)
defers automatic review before CI classification can trigger dispatch. The wait
keeps `conflictSha` in its job JSON, even when a push changes the head. GitLab
errors and pending merge checks do not count as resolution. After resolution
Mira starts a fresh CI wait budget for the current head, even with push reviews
disabled. An explicit `@mira review` takes over without waiting for resolution,
including on a closed or merged MR. Automatic waits retire when the MR is
closed or merged. A completed review stays on the separate status-only path
and does not restart when the conflict disappears.

Mira posts a separate marked conflict notice. On resumption it only deletes
standalone, single-note discussions authored by the known bot with an exact
conflict or CI wait marker for the original SHA. The new status starts a fresh
note, preserving replies and completed reviews. Cleanup is best effort; an
unavailable delete endpoint does not prevent review.

## What “required CI” means

Use the MR's `head_pipeline`, including a current merged-result ref with a
synthetic SHA. Otherwise use the newest exact SHA match. Combine the pipeline
status with jobs and bridge jobs. An `allow_failure` job never delays a review;
its failure is a warning. Manual jobs without `allow_failure` block CI, not the
code review. A canceled run is distinct from a failed test. Missing CI and an
unavailable API are distinct; neither is reported as a successful test run.

## Publishing

One summary note (`<!-- mira:summary -->`), the same as a review. Presence is
that same note with `<!-- mira:ack:<sha>:<kind> -->`. A repeat WAIT on the same
SHA does **not** change the joke. A kind change (wait → green) and the final
review are an `updateNote`.

Only reviews are recorded. Existing worker CI outcomes and key suffixes remain
unchanged. Blocked/canceled states use the `none` suffix and omit worker evidence.
The publisher checks the head and readiness again before posting the verdict.
Only an OK verdict with acceptable CI and merge state can get the bot's Approve.
Conflicts, a required rebase, failed or unfinished checks and unknown mergeability
prevent approval. Waiting and refreshes never resolve finding discussions.

Live reviews published with this version get a `review` watch. On the same SHA
Mira edits the readiness block and reconciles approval without calling the model.
Fallback polling is 30 seconds while active or checking and five minutes otherwise.
Closing or merging ends tracking. A new head drops the old approval and triggers
one reminder per review when `reviewOn.push` is off and manual review is enabled.
Draft MRs do not receive a reminder. Existing reviews are not backfilled.

## Context for the agent

Red CI is **extra information** for a full review, not a separate mode.
`ReviewContext.ci` (the outcome plus truncated traces of failed required jobs)
goes into the prompt. Logs are read **only** when a red review starts, not on
every WAIT. The prompt forbids a “pipeline failed” finding.

## Code

| What | Where |
| --- | --- |
| Job classification | `src/core/ci/presence/classify-required-ci.ts` |
| Failed jobs / traces | `src/core/ci/failures/` |
| Phrase pools + compose | `src/core/presence/` |
| Port | `VcsCiReader` in `src/core/ports/index.ts` |
| GitLab | `src/adapters/vcs/gitlab/gitlab-ci-reader.ts` |
| Durable checks | `src/core/orchestrator/check-ci-watch.ts`, `src/adapters/store/postgres/postgres-ci-watch.ts` |
| Decision point | `src/core/orchestrator/pipeline.ts` |
