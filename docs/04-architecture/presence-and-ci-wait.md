# Presence: Mira's greeting and waiting for required CI

This document describes Mira's **pre-review comment**: a playful ack on the MR
while required CI is still running, and a different tone once the review
actually starts. Implementation: `src/core/presence/`, `src/core/ci/presence/`,
the `VcsCiReader` port, the `GitLabCiReader` adapter; the decision point is in
`createReviewPipeline`.

> The review pipeline — [review-pipeline.md](./review-pipeline.md).
> Mira **is not** a job in GitLab CI — it only **reads** status and logs.

## When we speak

Only if the key is live (otherwise `unavailable-review` remains) and the trigger
is **not** `manual` / `chatops` (`@mira review` does not wait for CI).

A repeat `@mira review` / CLI on an already recorded SHA writes a separate
`rereview` ack into the same summary note — so it is visible that a re-review
has started.

The `VcsCiReader` port is optional in the pipeline: without it, behavior is as
before (checkout + review immediately). In `main.ts` the adapter is always
wired in.

## Tree

```text
classify CI
  → wait  → WAIT ack → onWaiting → no checkout, no seen
  → settled (green/red/none/timeout)
        → ReviewKey + ci.kind
        → seen? yes, red/timeout → onCiMayChange, skip (no new ack)
        → seen? yes, otherwise → skip
        → seen? no → START ack → review (+ traces if red)
  → CI API error / manual / no reader → review without a ci tag
  → `@mira review` / CLI + seen → REREVIEW ack → review (without a CI tag)
```

## What “required CI” means

Jobs of the current `headSha` pipeline **except** `when: manual` (deploy play
buttons and the rest of the optional tail). A pipeline in status `manual`, when
it is stuck only on such jobs, means for Mira that the required part has
already finished.

`allow_failure: true` on an ordinary job does not paint the wait red.

Raw `pipeline.status` is **not** used: otherwise we would wait forever for
“waiting for tests” on a manual Deploy.

## Publishing

One summary note (`<!-- mira:summary -->`), the same as a review. Presence is
that same note with `<!-- mira:ack:<sha>:<kind> -->`. A repeat WAIT on the same
SHA does **not** change the joke. A kind change (wait → green) and the final
review are an `updateNote`.

`StateStore.record` / `seen` are written **only** after a review, not after an
ack. The key includes the CI outcome (`promptVersion+ci.red` / `+ci.green` /
…): red→green on the same SHA is a new review. A repeat red is a skip. On
red/timeout the orchestrator re-enqueues after `CI_RETRY_MS`; a later webhook
event for the same SHA is accepted.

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
| GitLab | `src/adapters/vcs/gitlab/ci-reader.ts` |
| Decision point | `src/core/orchestrator/pipeline.ts` |
