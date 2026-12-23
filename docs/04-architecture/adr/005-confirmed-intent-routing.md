# 005. Core routes natural requests using confirmed project vocabulary

- Status: Accepted
- Date: 2026-12

## Scope

Selection of an existing MR action after an explicit `@mira` mention.

## Context

Commands are reliable but require people to remember syntax. The same words can
mean a new review in a summary or checking one fix under a finding. Neither a
model guess nor a conversation between people authorizes a GitLab write.

## Decision

Core keeps shortcuts, then searches confirmed phrases within a project and
discussion context. Ordered synonym matches can bypass classification. The
worker compares novel requests with ranked examples in an isolated model call.
Optional `reply` v2 fields carry hints and a closed intent/mode pair, never
targets. Core decides whether to answer, use a tool or ask. Inferred mutes
always require confirmation. Postgres serializes turns per participant and
stores feedback separately from short-lived proposals.

## Alternatives

| Option | Why not |
| --- | --- |
| Separate classification service or queue | Another deployment and protocol for one decision |
| Direct model tools and automatic learning from successes | Execution success is not evidence of user intent |
| Embedding service and approximate auto-execution | Extra infrastructure and unsafe near matches |

## Consequences

Update workers and the result consumer before the API. Old workers ignore the
optional fields. Unknown questions can cost two calls. Review keys do not change.

## References

- [ChatOps](../triggers.md#natural-requests)
- [Worker protocol](../../03-reference/worker-contract.md#payload-reply)
