---
phase: 06-agent-and-tools
plan: "02"
subsystem: worker
tags: [harness, mcp, tools]

requires:
  - phase: 06-agent-and-tools
    provides: review.mode, engine capabilities, and a harness pack the worker can check at startup
provides:
  - pack.yml mcp list of stdio and http servers, inherited from the nearest pack that sets it
  - startup resolution of ${MIRA_MCP_*} references and one tool catalog per routed pack
  - startup refusal of MIRA_MCP_CONFIG
affects: [06-03]

tech-stack:
  added: []
  patterns:
    - "mcp is inherited as a whole list from the nearest pack that sets the key"
    - "The revision hashes unresolved ${MIRA_MCP_*} text; secrets are substituted only when a server is opened"

key-files:
  created:
    - src/worker/harness/mcp.ts
    - src/adapters/tools/mcp/resolve-refs.ts
    - src/entrypoints/worker/pack-tools.ts
  modified:
    - src/worker/ports/harness.ts
    - src/worker/harness/build-catalog.ts
    - src/worker/runtime/execute.ts
    - src/entrypoints/worker/main.ts
    - src/config/worker.ts

key-decisions:
  - "The revision hashes the unresolved mcp list so a secret never enters it"
  - "Each command receives the tool catalog of its own pack; a pack with no mcp gets none"
  - "Docs and stay with 06-03"

patterns-established:
  - "parseMcpServers checks references and leaves ${MIRA_MCP_*} as text; resolveMcpRefs substitutes them at startup"
  - "openPackTools connects routed packs that support the engine, and closes anything already open when a later pack fails"

requirements-completed: [MCP-01, MCP-02, MCP-03]

duration: 18min
completed: 2026-12-18
---

# Phase 6 Plan 2: Pack MCP servers Summary

**Harness packs declare MCP servers, the worker opens each routed pack once, and `MIRA_MCP_CONFIG` stops startup**

## Performance

- **Duration:** 18 min
- **Started:** 2026-12-18T21:10:00Z
- **Completed:** 2026-12-18T21:28:00Z
- **Tasks:** 2 (plus a precondition check)
- **Files modified:** 31

## Accomplishments

- `pack.yml` accepts an `mcp` list of stdio and http servers. Every error in the 06-SPEC table is a `HarnessError` prefixed with `harness: pack "<name>": `. The nearest pack that sets `mcp` wins, and `mcp: []` turns inherited servers off.
- The pack revision hashes the unresolved list. `${MIRA_MCP_*}` is checked at parse time and replaced at startup from `MIRA_MCP_<NAME>` or `MIRA_MCP_<NAME>_FILE`. Any other `${...}` reference is a harness error.
- A routed pack with servers on an engine whose `capabilities.tools` is false stops startup and points at `home/`.
- The worker opens those servers once, after the engine fit check and before the env scrub, and gives each command the catalog of its own pack. A pack with no `mcp` contributes none.
- `MIRA_MCP_CONFIG` throws `MIRA_MCP_CONFIG was removed; declare MCP servers in a harness pack (docs/03-reference/harness.md)`. The YAML file parser and `mcpPromptTag` are gone.

## Task Commits

Each task was committed atomically:

1. **Task 1: mcp in the harness format** - `d804b0e` (feat)
2. **Task 2: Wire pack tools into the worker; remove MIRA_MCP_CONFIG** - `eec92d5` (feat, breaking)

**Plan metadata:** committed with this summary.

_Note: TDD tasks were not split into a separate RED commit. See Deviations._

## Files Created/Modified

- `src/worker/ports/harness.ts` - `McpServerSpec` and `HarnessPack.mcp`
- `src/worker/harness/mcp.ts` - `parseMcpServers`
- `src/worker/harness/defaults.ts` - server-name and reference patterns
- `src/worker/harness/manifest.ts` - `mcp` is a pack key
- `src/worker/harness/revision.ts` - hash includes `mcp`
- `src/worker/harness/build-catalog.ts` - nearest-pack inheritance
- `src/worker/harness/check-engine.ts` - tools capability check
- `src/adapters/tools/mcp/resolve-refs.ts` - substitute `${MIRA_MCP_*}`
- `src/adapters/tools/mcp/connect-mcp.ts` - connect pack specs; `openMcpFile` removed
- `src/entrypoints/worker/pack-tools.ts` - open and close per routed pack
- `src/entrypoints/worker/main.ts` - wire catalogs into `executeCommand`
- `src/worker/runtime/execute.ts` - `tools` is a map keyed by pack name
- `src/config/worker.ts` - `MIRA_MCP_CONFIG` is a removed variable
- `src/adapters/tools/mcp/mcp-config.ts` - deleted
- `src/adapters/operator/mcp/server.ts`, `deps.ts`, `src/entrypoints/api/operator-mcp.ts` - comments no longer name the removed variable

## Decisions Made

- Secrets stay out of the revision. `parseMcpServers` keeps `${MIRA_MCP_*}` as text; `resolveMcpRefs` runs only when a server is about to be connected.
- A command for a pack that is not in the tools map sees `tools: undefined`, including the default pack when only another pack declared servers.
- Docs, `harness.md`, and the memory bank stay with 06-03. This plan does not edit `docs/`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Comments outside the adapter still named `MIRA_MCP_CONFIG`**
- **Found during:** Task 2
- **Issue:** The plan's `src` search allows the string only in the removal message and its test. Operator MCP comments still said the operator server is not part of `MIRA_MCP_CONFIG`.
- **Fix:** Those three comments now say the operator server is separate from harness-pack MCP tools.
- **Files modified:** `src/adapters/operator/mcp/server.ts`, `src/adapters/operator/mcp/deps.ts`, `src/entrypoints/api/operator-mcp.ts`
- **Verification:** `rg` of `MIRA_MCP_CONFIG|openMcpFile|loadMcpServers|mcpPromptTag` under `src` matches only `src/config/worker.ts` and `src/config/worker.test.ts`
- **Committed in:** `eec92d5` (Task 2 commit)

**2. [Rule 3 - Blocking] The new removed-env check tripped the existing hoist lint**
- **Found during:** Task 2
- **Issue:** `if (isPresent(trimmed(env, 'MIRA_MCP_CONFIG')))` is two calls in one condition, which `mira/hoist-if-calls` warns on.
- **Fix:** The trimmed value is stored in `removedMcpConfig` before the `isPresent` check. The error text is unchanged. The older checks in the same function were left as they were.
- **Files modified:** `src/config/worker.ts`
- **Verification:** `npm run lint` reports no warning on the new check
- **Committed in:** `eec92d5` (Task 2 commit)

---

**Total deviations:** 2 auto-fixed (2 blocking)
**Impact on plan:** Both keep the plan's search and lint bar green. No new behavior beyond the spec.

### TDD commits

`workflow.tdd_mode` is on, and each task is `tdd="true"`. Tests were written from the plan before the matching production code. Task 1's new tests failed (5 failures: unknown key `mcp`, unchanged revision, no engine throw, missing `mcp.ts`). Task 2's config and execute tests failed on the old behavior, and the new files failed to import. No `test(06-02)` RED commit was made: `verify-change` requires a green typecheck, lint, and test before every commit, and each task's done line names one `feat(worker)` commit.

### Task 0

`review-agent` is in `src/worker/ports/harness.ts`. `capabilities` is in `src/worker/harness/check-engine.ts`. `openMcpFile` and `connectMcpServers` were absent from `src/entrypoints`. `mcpPromptTag` and `functionName` were absent outside `src/adapters/tools`. `git status --porcelain -- src` was empty.

## Issues Encountered

None

## User Setup Required

None for a fresh install. A process that still sets `MIRA_MCP_CONFIG` stops at startup. Move the servers under `mcp:` in the harness pack and pass secrets as `MIRA_MCP_*` variables.

## Next Phase Readiness

- Ready for `06-03` (docs, Claude Code example, memory bank). This plan did not edit `docs/`.
- `.env.example` still has a commented `MIRA_MCP_CONFIG` line. It does not set the variable. 06-03 should drop it when it rewrites the environment docs.
- Chunked and agent review behavior from 06-01 is unchanged. MCP catalogs are selected by pack name inside `executeCommand`.

## Self-Check: PASSED

- Task commits exist: `d804b0e`, `eec92d5`.
- Created files exist: `src/worker/harness/mcp.ts`, `src/adapters/tools/mcp/resolve-refs.ts`, `src/entrypoints/worker/pack-tools.ts`.
- Deleted files are gone: `src/adapters/tools/mcp/mcp-config.ts`, `src/adapters/tools/mcp/mcp-config.test.ts`.
- `rg -n "node:fs|from 'yaml'" src/worker/harness` has no match.
- `rg` of `MIRA_MCP_CONFIG|openMcpFile|loadMcpServers|mcpPromptTag` under `src` matches only the removal message and its test.
- `npm run typecheck`, `npm run lint`, `npm test` (1150 pass, 1 skipped), and `npm run build` passed on the Task 2 tree.
- Unrelated dirty files under `.agents/` and untracked `.planning/workstreams/core/config.json` were not staged.

---
*Phase: 06-agent-and-tools*
*Completed: 2026-12-18*
