---
phase: 06-agent-and-tools
plan: "03"
subsystem: docs
tags: [harness, agent-mode, mcp, adr]

requires:
  - phase: 06-agent-and-tools
    provides: review.mode agent, capability checks, and MCP servers declared on harness packs
provides:
  - Claude Code example pack in agent review mode, with the agent prompt files and a harness test
  -, harness reference for review.mode and pack MCP, and removal of mcp-config.md
  - memory bank, security, and observability descriptions of agent mode and pack MCP
affects: []

tech-stack:
  added: []
  patterns:
    - "One worker checks every routed pack against engine capabilities at startup"
    - "HTTP engines take MCP from the pack mcp list; CLI and SDK agents configure MCP in home/"

key-files:
  created:
    - The decision record was removed when the ADR log was cleared on 2026-12-19.
    - examples/cli-claude-code/harness/default/system/review-agent.md
    - examples/cli-claude-code/harness/default/prompts/review-agent.md
  modified:
    - examples/cli-claude-code/harness/claude-code/pack.yml
    - docs/03-reference/harness.md
    - docs/02-guides/customize-harness.md
    - .agents/instructions/architecture.md

key-decisions:
  - " amends and does not supersede it: MCP moves into packs, the old decision stays as history"
  - "The Claude Code example test keeps the real cli runner, which already declares workspace access"

patterns-established:
  - "Agent prompt files are copied into an example harness byte for byte from harness/default"

requirements-completed: [DOC-03]

duration: 12min
completed: 2026-12-19
---

# Phase 6 Plan 03: Agent mode docs Summary

**Claude Code example reviews in agent mode, and plus the harness docs record one worker checked against pack capabilities and pack MCP**

## Performance

- **Duration:** 12 min
- **Started:** 2026-12-18T21:30:00Z
- **Completed:** 2026-12-18T21:42:00Z
- **Tasks:** 4 (Task 0 preconditions, then 3 committed tasks)
- **Files modified:** 23

## Accomplishments

- The `claude-code` pack sets `review.mode: agent` and ships both agent prompt files. The example harness test requires that mode and still fits the `cli` engine.
- records one worker, pack `review.mode`, and pack `mcp`, checked against engine capabilities. is amended, not superseded.
- `harness.md` documents `review.mode`, the agent files, `{{mr.base_sha}}`, `mcp`, secret references, and the new error texts from the code. `mcp-config.md` is deleted.

## Task Commits

Each task was committed atomically:

1. **Task 1: Claude Code example in agent mode** - `94e5ec0` (feat)
2. **Task 2: reference docs** - `24190e8` (docs)
3. **Task 3: Concepts, operations, memory bank, link check** - `d1b4a28` (docs)

Task 0 was a precondition check and has no commit.

**Plan metadata:** the commit that adds this file.

## Files Created/Modified

- `examples/cli-claude-code/harness/claude-code/pack.yml` - `review.mode: agent`
- `examples/cli-claude-code/harness/default/system/review-agent.md` - byte copy of the built-in agent system file
- `examples/cli-claude-code/harness/default/prompts/review-agent.md` - byte copy of the built-in agent prompt
- `examples/cli-claude-code/README.md` - agent mode and CLI MCP live in `home/`
- `src/entrypoints/worker/example-harness.test.ts` - asserts `review.mode === 'agent'`
- The decision record was removed when the ADR log was cleared on 2026-12-19.
- `docs/03-reference/harness.md` - mode, agent files, base SHA, MCP, errors
- `docs/03-reference/mcp-config.md` - deleted
- `docs/03-reference/environment.md` - `MIRA_MCP_<NAME>` / `_FILE` instead of `MIRA_MCP_CONFIG`
- `docs/02-guides/customize-harness.md` - agent mode, HTTP MCP, upgrade row
- `docs/01-concepts/domain-glossary.md` - pack `mcp:` and agent review mode
- `docs/05-operations/security.md` - pack MCP source; agent mode runs commands in the checkout
- `docs/05-operations/observability.md` - `mcp.tools` with `pack`, `count`, `tools`
- `.agents/instructions/architecture.md`, `codebase-map.md`, `tech-stack.md` - digest of the same facts
- `.env.example` - comment points at the pack `mcp:` list

## Decisions Made

- The decision record was removed when the ADR log was cleared on 2026-12-19.
- The example test keeps `assertHarnessFitsEngine(catalog, runner)`. The `cli` runner already has `capabilities: { workspace: true, tools: false }` and `validateParams`. A bare `{ name, capabilities }` object would reject the pack's `params`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Harness reference matched the code where an old sentence had gone stale**
- **Found during:** Task 2 (and reference docs)
- **Issue:** The revision sentence still said six files, and the unknown-key row omitted `mcp`. Both contradicted `revision.ts` and `PACK_KEYS`.
- **Fix:** The revision sentence includes optional agent files, `review.mode`, and unresolved `mcp`. The unknown-key cause lists `mcp`.
- **Files modified:** `docs/03-reference/harness.md`
- **Verification:** Compared with `src/worker/harness/revision.ts` and `manifest.ts`
- **Committed in:** `24190e8` (Task 2)

**2. [Rule 2 - Missing Critical] Added the removed-env row the verify step requires**
- **Found during:** Task 2
- **Issue:** `harness.md` had no removed-env table. The task's done check allows `MIRA_MCP_CONFIG` only on the upgrade row and a removed-env row.
- **Fix:** Added "Removed environment variables" with `MIRA_MCP_CONFIG` → `mcp:` in a pack.
- **Files modified:** `docs/03-reference/harness.md`
- **Verification:** `rg` of `MIRA_MCP_CONFIG|mcp-config.md` under `docs/02-guides` and `docs/03-reference` matches only those two rows
- **Committed in:** `24190e8`

**3. [Rule 3 - Blocking] Memory-bank MCP text lived in tech-stack, not integrations.md**
- **Found during:** Task 3
- **Issue:** `.agents/instructions/integrations.md` does not exist. `architecture.md` had no `MIRA_MCP_CONFIG` line. Both mentions were in `tech-stack.md`.
- **Fix:** Updated `tech-stack.md` (env name and the MCP bullet, linking `harness.md#mcp-servers-mcp`). Added the pack-MCP and agent-mode sentences to the Worker harness section of `architecture.md`.
- **Files modified:** `.agents/instructions/tech-stack.md`, `.agents/instructions/architecture.md`
- **Verification:** `rg` of `MIRA_MCP_CONFIG|mcp-config` under `.agents` is empty
- **Committed in:** `d1b4a28`

**4. [Rule 2 - Missing Critical] Dropped the removed env name from the operator ADR alternative and the example env file**
- **Found during:** Task 3
- **Issue:** 's alternatives cell and `.env.example` still named `MIRA_MCP_CONFIG` and the deleted reference page. 06-02 left the env comment for this plan. The docs grep allows that string only in, the upgrade row, and the removed-env row.
- **Fix:** The cell now says "the model MCP catalog" and leaves the reason unchanged. `.env.example` points at a pack `mcp:` list and `MIRA_MCP_<NAME>` / `_FILE`.
- **Files modified:** `, `.env.example`
- **Verification:** `rg` of `docs`, `README.md`, and `AGENTS.md` matches only the four allowed places
- **Committed in:** `d1b4a28`

---

**Total deviations:** 4 auto-fixed (1 bug, 2 missing critical, 1 blocking)
**Impact on plan:** The decision and the docs the plan named are unchanged in meaning. The extra edits keep error text, the env example, and the docs grep aligned with the code.

## Issues Encountered

- The link checker exits 1 on two pre-existing links in `docs/01-concepts/domain-glossary.md` to `docs/03-reference/finding-fingerprint.md`. That file is not in the tree (`finding-schema.md` is). Phase 5 left those links out of scope, and this plan does not list them, so they were not retargeted.
- `gsd-sdk` is not on PATH. `STATE.md` and `ROADMAP.md` were updated in the shape this workstream already uses.
- Commit `7f0c2a8` (`chore: set the package license to MIT and drop Cursor from the description`) landed on `main` between Task 2 and Task 3. This plan did not stage `package.json`.

## User Setup Required

None for a new install. A worker that still sets `MIRA_MCP_CONFIG` stops at startup. Move the servers under `mcp:` and replace literal secrets with `${MIRA_MCP_*}`, as the upgrade table in `docs/02-guides/customize-harness.md` says.

## Next Phase Readiness

- Phase 6 and runtime milestone v1.0 model-harness are complete. This workstream has no incomplete plan.
- Future items stay in `REQUIREMENTS.md`: agent mode for describe/reply, worker MCP inside CLI agents, optional CLI API key, editor rename.

## Threat Flags

| Flag | File | Description |
| --- | --- | --- |
| threat_flag: process-spawn | `examples/cli-claude-code/harness/claude-code/pack.yml` | `review.mode: agent` lets Claude Code run commands in the checkout. The CLI engine limits HOME and the environment, not which binaries the image contains. `docs/05-operations/security.md` says so. |

## TDD Gate Compliance

Task 1 is `tdd="true"` on an `execute` plan. The new assertion failed first (`chunked !== agent`). The plan's done line is one `feat(examples)` commit, and verify-change refuses a red tree, so the failing test was not committed on its own. The green commit contains the test and the example harness.

---
*Phase: 06-agent-and-tools*
*Completed: 2026-12-19*

## Self-Check: PASSED

- The decision record was removed when the ADR log was cleared on 2026-12-19.
- FOUND: both example `review-agent.md` files
- GONE: `docs/03-reference/mcp-config.md`
- FOUND commits: `94e5ec0`, `24190e8`, `d1b4a28`
