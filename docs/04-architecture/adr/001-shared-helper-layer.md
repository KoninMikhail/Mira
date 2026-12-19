# 001. Shared helpers are their own layer

- Status: Accepted
- Date: 2026-12

## Scope

Where domain-agnostic helpers live, and which layers may import them.

## Context

The same guards (`isPresent`, `isRecord`) and error formatting were copied across core, worker,
adapters, and contracts. `contracts` and `worker` could not import a common module: the lint
plugin classified `src/shared` as `other` and rejected that edge.

## Decision

`src/shared` is the `shared` layer. Every layer may import it, including `contracts`, `worker`,
and `worker/ports`. It imports nothing else from `src/`. Bare imports are only `node:*` and
`es-toolkit`. Helpers stay pure: no I/O, no env, no Mira domain terms. `contracts` still cannot
import packages, so a generic helper it needs is written in `shared`.

## Alternatives

| Option | Why not |
| --- | --- |
| Leave a private copy in each layer | The copies already drifted and the lint exception would be permanent. |
| Put helpers in `contracts` | Contracts would gain behavior that is not the wire format, and worker would import them for the wrong reason. |

## Consequences

- Local copies of a `shared` helper are removed in favor of the category barrel.
- `scripts/lint/oxlint-plugin.mjs` has a `shared` layer and a bare-import check.
- A new generic helper goes to `src/shared/lib/<category>/` only when `es-toolkit` does not already provide it.

## References

- [conventions.md](../../../.agents/instructions/conventions.md)
- [overview.md](../overview.md)
