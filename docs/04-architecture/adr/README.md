# Architecture Decision Records (ADR)

Repo-level decisions: why an approach was chosen. Gate and template: skill `create-adr`,
rule `.cursor/rules/adr.mdc`.

Parent section: [../README.md](../README.md). Architecture: [../overview.md](../overview.md).

## Log

Cleared on 2026-12-19, when the project was rebooted. Records 001–033 were removed.
They are not a source of truth and must not be restored.

The next file is `007-<slug>.md`.

| # | Title | Status | File |
| --- | --- | --- | --- |
| 001 | Shared helpers are their own layer | Accepted | [001-shared-helper-layer.md](./001-shared-helper-layer.md) |
| 002 | One published image per agent CLI | Superseded by 003 (names) | [002-cli-worker-images.md](./002-cli-worker-images.md) |
| 003 | Name the API worker image and build CLI images on it | Accepted | [003-worker-api-and-cli-images.md](./003-worker-api-and-cli-images.md) |
| 004 | Persist CI waits and refresh published reviews separately | Accepted | [004-durable-ci-watches.md](./004-durable-ci-watches.md) |
| 005 | Core routes natural requests using confirmed project vocabulary | Accepted | [005-confirmed-intent-routing.md](./005-confirmed-intent-routing.md) |
| 006 | Measure pilot adoption from observed events | Accepted | [006-pilot-observations.md](./006-pilot-observations.md) |
