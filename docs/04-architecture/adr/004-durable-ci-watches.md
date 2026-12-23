# 004. Persist CI waits and refresh published reviews separately

- Status: Accepted
- Date: 2026-12

## Scope

How the orchestrator resumes a review after a restart and reports later changes to GitLab CI and mergeability.

## Context

An MR event can precede pipeline creation. A retry can change CI without changing the
source SHA, and the target branch can introduce conflicts without a push to the MR.
An in-process retry timer disappears when the orchestrator restarts.

## Decision

Postgres holds a pending review and a published-head watch separately per MR.
Pipeline and MR hooks wake existing rows. The orchestrator leases due rows, reads
GitLab again and also polls on a deadline. Only the pending path can dispatch work.
The published path updates a marked part of the summary and the bot's advisory approval.
A changed head retires the old watch with at most one manual-review reminder.

## Alternatives

| Option | Why not |
| --- | --- |
| Webhooks alone | Delivery can be missed, duplicated or reordered. |
| Process timers | Waiting jobs disappear across deploys. |
| Re-run the worker on every CI event | Repeats model calls and can overwrite newer feedback. |

## Consequences

Core creates `mr_ci_watch` and a due-time index. The two core roles share the database.
Background reads continue while reviewed MRs are open. The worker schema and review
key format do not change. Manually provisioned hooks need Pipeline events enabled.

## References

- [CI wait and readiness](../presence-and-ci-wait.md)
- [GitLab pipeline events](https://docs.gitlab.com/user/project/integrations/webhook_events/#pipeline-events)
