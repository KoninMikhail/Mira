# Phase 1 spec: contracts and layer boundaries

**Requirements:** CTR-01, CTR-02 · **Depends on:** none · **Changes live behavior:** no

## Goal

`core` and the future `worker` share one versioned wire contract that has no
dependencies, and lint fails when a layer imports something it must not.

## Deliverables

1. `src/contracts/worker/` with the files and exports from
   [INTERFACES.md §2](../../INTERFACES.md#2-contracts--srccontractsworker).
2. Domain types moved into contracts, re-exported from `src/core/domain/index.ts`
   and `src/core/policy/types.ts` so **no other file changes its imports**.
3. A codec (`encode*`, `decode*`, `validate*`, `peekCommandHeader`) with full
   validation and the error taxonomy from INTERFACES.md §2.6.
4. An oxlint rule `mira/layer-boundaries` in `scripts/lint/oxlint-plugin.mjs`,
   enabled as `error` in `.oxlintrc.json`, implementing INTERFACES.md §1.
5. Reference doc `docs/03-reference/worker-contract.md` and a row in
   `docs/03-reference/README.md`.

## Behavior

### Contract values

- `schemaVersion` is the number `1`. Any other value is rejected.
- Timestamps are ISO-8601 strings that `Date.parse` accepts and that end with `Z`.
- `deadlineAt` must be strictly later than `issuedAt`.
- `commandId`: non-empty string, at most 200 characters.
- `attempt`: integer `>= 1`.
- `route`: matches `ROUTE_NAME_PATTERN`.
- `model`, `target.projectId`, `target.projectPath`, `target.headSha`,
  `repo.httpUrl`, `repo.sourceBranch`, `repo.targetBranch`,
  `repo.diffRefs.*`: non-empty strings.
- `repo.httpUrl` starts with `https://` or `http://` and contains no `@`
  (credentials are never sent on the bus).
- `target.mrIid`: integer `>= 1`.
- `repo.diffRefs.headSha` must equal `target.headSha`.
- `policy.maxFindings`: integer `>= 1`. `policy.contextBudget.maxChunkTokens`:
  integer `>= 1`. `policy.ignoredGlobs`: array of strings.
- Enumerations (`kind`, `trigger`, `mode`, `channel`, `role`, `strictness`,
  `locale`, `estimate`, ci `status`, failure `class`, failure `code`,
  `outcome.status`, verdict, severity, category, confidence) accept only the
  union members.
- Result `failed` outcome: `failure.message` is a string of at most 400 characters.
- Result `succeeded` outcome for `review`: `output` is validated as a
  `ReviewResult` (verdict, summary string, findings array of `Finding`,
  optional `degradations` string array). For `describe`: `output.description`
  string. For `reply`: `output.body` string. `degradations` is a string array.

### Size limit

`encodeCommand`/`encodeResult` throw `too-large` when the encoded buffer is
larger than 1 MiB. `decode*` throw `too-large` before parsing.

### Forward compatibility

Unknown fields are dropped by the decoder. A new optional field is a minor
change and keeps `schemaVersion: 1`. Renaming or removing a field, adding a
required field, or changing a meaning needs `schemaVersion: 2` and both
versions accepted by `core` during the rollout. This rule goes into the
reference doc.

### Layer rule

The rule resolves every **relative** import specifier (`import`, `export … from`,
dynamic `import()` with a string literal) against the importing file, finds
both layers from the path segment after `src/`, and reports when the pair is
forbidden by INTERFACES.md §1. Bare specifiers (`node:fs`, `openai`) are
ignored, except: files under `src/contracts/` may import only `node:*`
built-ins. Test files follow the same rule as the code next to them.

## Out of scope

- No worker runtime, no adapters, no transport (Phase 2+).
- No change to `src/core/routing/envelope.ts` or typed-delivery code.
- No change to behavior of any existing module.

## Acceptance

- `npm run typecheck`, `npm run lint`, `npm test` green.
- Codec tests: one valid fixture per kind round-trips with `deepEqual`; every
  row of the rejection table in plan 01-01 fails with the listed code and path.
- Lint fixture test: forbidden imports reported, allowed imports not reported.
- `rg -n "from '../../worker" src/core` returns nothing.

## Plans

- [x] [01-01](./01-01-PLAN.md) — contract types, moved domain types, codec, tests
- [x] [01-02](./01-02-PLAN.md) — `mira/layer-boundaries` lint rule and reference doc
