# 006. Measure pilot adoption from observed events

- Status: Accepted
- Date: 2026-12

## Scope

Business reporting for the GitLab review pilot, independent of operational monitoring.

## Context

Review snapshots may be overwritten or produced in dry-run. Process counters disappear
on restart. Neither source establishes which person acted after a live review.

## Decision

Core records scoped webhook facts and completed live publications in separate Postgres tables.
Stable note IDs, review command IDs, heads and finding fingerprints deduplicate retries.
Reporting compares UTC calendar periods and keeps manual value judgments separate from automatic
activity. Exports have dedicated read credentials, with individual detail separately scoped.

## Alternatives

| Option | Why not |
|---|---|
| Reconstruct history from review snapshots | Mixes dry-runs, reruns and publication times. |
| Scrape GitLab on each download | Cost and reproducibility depend on GitLab availability and later edits. |

## Consequences

Collection must be enabled on both core roles. Pre-pilot usage is unknown; recent follow-up
cohorts and manual assessments can change. No changes to worker messages or review keys.

## References

- [Pilot analytics reference](../../03-reference/pilot-analytics.md)
