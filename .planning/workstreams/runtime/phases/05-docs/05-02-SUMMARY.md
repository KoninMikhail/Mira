---
phase: 05-docs
plan: "02"
subsystem: docs
tags: [harness, worker-engine, compose, memory-bank, contract-v2]

requires:
  - phase: 05-docs
    provides: harness.md, customize-harness.md, contract v2 docs from 05-01
provides:
  - architecture and operations docs for the worker harness, engines, and review.v5
  - commented production harness mount that does not change the default
  - memory bank describing packs, WORKER_ENGINE, and contract v2
affects: [06-agent-and-tools]

tech-stack:
  added: []
  patterns:
    - "Core sends the task and reads results; the worker owns prompts through the harness"
    - "Removed names stay in Removed tables, the v1 upgrade section, and ADR history"

key-files:
  created:
    - .planning/workstreams/runtime/phases/05-docs/check-links.mjs
  modified:
    - docs/04-architecture/overview.md
    - docs/04-architecture/worker-layer.md
    - docs/05-operations/deployment.md
    - docs/05-operations/security.md
    - deploy/docker-compose.prod.yml
    - .agents/instructions/architecture.md
    - .agents/instructions/codebase-map.md

key-decisions:
  - "The review key stays review.v5 plus a CI suffix; core logs review.harness and does not put the harness revision in the key"
  - "Production compose keeps the image harness; the mount and MIRA_HARNESS_DIR stay commented"
  - "WORKER_LLM_BASE_URL is optional in compose because only the openai engine requires it"

patterns-established:
  - "A new engine is src/adapters/llm/<name>/ plus one ENGINE_FACTORIES entry; a new model setting is a pack.yml key in manifest.ts"

requirements-completed: [DOC-02]

duration: 17min
completed: 2026-12-18
---

# Phase 5 Plan 2: Architecture, operations, and memory bank Summary

**Architecture, operations, and the memory bank now describe the worker harness, `WORKER_ENGINE`, contract v2, and a commented production mount**

## Performance

- **Duration:** 17 min
- **Started:** 2026-12-18T20:19:00Z
- **Completed:** 2026-12-18T20:36:00Z
- **Tasks:** 3 (plus a precondition check)
- **Files modified:** 18

## Accomplishments

- Architecture and operations docs say core sends the task (MR, diff refs, CI, project policy) and reads results. The worker owns prompts and model settings through the harness and selects `WORKER_ENGINE` (`openai`, `anthropic`, `cursor`, `opencode`, `cli`).
- The review key is `review.v5` plus a CI suffix. Chunk budget and attempts come from the pack (`review.maxChunkTokens`, `review.estimate`, `review.attempts`). Core logs `review.harness`.
- `security.md` states the harness is trusted operator configuration and describes the CLI clean room. Production compose shows a commented read-only harness mount and no longer requires `WORKER_LLM_BASE_URL`.
- The memory bank describes packs, engines, and contract v2, and links to `docs/` instead of copying the guide.

## Task Commits

Each task was committed atomically:

1. **Task 1: Architecture, operations, production compose** - `f56cf5b` (docs)
2. **Task 2: Memory bank, README, AGENTS.md** - `558019d` (docs)
3. **Task 3: Leftover grep and link check** - `cd47105` (docs)

**Plan metadata:** committed with this summary.

## Files Created/Modified

- `docs/04-architecture/overview.md` - core sends the task; worker harness and `WORKER_ENGINE`; `harness/ (mounted)` on the component map
- `docs/04-architecture/review-pipeline.md` - `promptVersion` is `review.v5` plus the CI suffix; pack budget and attempts; `review.harness`
- `docs/04-architecture/worker-layer.md` - Harness subsection, engine wording, `cli` engine, schema v2 sketch
- `docs/04-architecture/decomposition-context-budget.md` - budget is the pack, not policy `context_budget`; partition algorithm kept
- `docs/04-architecture/triggers.md` - assistant prompt comes from the pack
- The decision record was removed when the ADR log was cleared on 2026-12-19.
- `docs/05-operations/deployment.md` - worker env, custom harness, CLI workers, schema v2 upgrade link
- `docs/05-operations/observability.md` - `harness.loaded` and `review.harness`
- `docs/05-operations/security.md` - Harness trust subsection
- `deploy/docker-compose.prod.yml` - optional base URL; commented `MIRA_HARNESS_DIR` and read-only volume
- `.agents/instructions/architecture.md` - Worker harness section
- `.agents/instructions/codebase-map.md` - harness, CLI example, engine and pack.yml extension points
- `.agents/instructions/tech-stack.md` - `WORKER_ENGINE` and `MIRA_HARNESS_DIR`
- `.agents/instructions/project-brief.md` - in locked decisions
- `.agents/README.md` - reference row mentions harness
- `README.md` - link to the customize-harness guide
- `.planning/workstreams/runtime/phases/05-docs/check-links.mjs` - relative Markdown link checker

## Decisions Made

- The review key stays `review.v5` plus a CI suffix. A harness edit does not change the key. Core logs `review.harness` (`command_id`, `model`, `harness_revision`).
- Production compose does not mount a harness unless an operator uncomments the volume and `MIRA_HARNESS_DIR`.
- `WORKER_LLM_BASE_URL` is optional in compose. The worker requires it only for `openai` and reports a missing URL at startup. That matches `src/config/worker.ts`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Workflows still described stack profiles and `WORKER_OPENAI_PROFILE`**
- **Found during:** Task 2 (Memory bank, README, AGENTS.md)
- **Issue:** `.agents/workflows/harness-change.md` said legacy `profiles/*.md` still feed the review key. `.agents/workflows/llm-engine.md` still named `WORKER_OPENAI_PROFILE`. The task grep covers all of `.agents`.
- **Fix:** Dropped the legacy bullet. The engine workflow lists `cli` and no longer names the removed profile variable.
- **Files modified:** `.agents/workflows/harness-change.md`, `.agents/workflows/llm-engine.md`
- **Verification:** The task 2 grep over `.agents`, `README.md`, and `AGENTS.md` returns nothing
- **Committed in:** `558019d` (Task 2 commit)

**2. [Rule 1 - Bug] still said policy removal happens in a later step**
- **Found during:** Task 3 (Leftover grep and link check)
- **Issue:** The consequence said `profile` and `contextBudget` leave the contract later. Phase 2 already removed them.
- **Fix:** The consequence now states that removal as done. The Context paragraph still names the old `prompts/` and `profiles/` trees. That paragraph is ADR history, and `.cursor/rules/adr.mdc` says not to rewrite it. Task 3 treats ADR history as an allowed leftover match. The context lines were left.
- **Files modified:** `
- **Verification:** The leftover grep no longer hits the consequence. Context line 13 still matches `profiles/`
- **Committed in:** `cd47105` (Task 3 commit)

---

**Total deviations:** 2 auto-fixed (2 bug)
**Impact on plan:** Both fixes make the docs match the code. No scope creep.

### Where the code differed from the plan text

- Startup `assertHarnessFitsEngine` fails when the default pack does not support the engine, or when a supporting pack has bad `params`. A model-specific pack that omits the engine does not fail startup; that command returns `invalid-command` / `model`. The Harness subsection says that.
- The plan asked to delete observability rows `worker.prompt_revision_mismatch`, `profiles.loaded`, and `profiles.reload_failed`. Those rows were already absent. `harness.loaded` and `review.harness` were added with the fields the code logs.
- `worker-layer.md` still sketched `schemaVersion: 1`, `contextBudget`, `profile`, and `promptRevision`. Those are leftovers, so the sketch now follows schema v2 and `harnessRevision`. The reference remains `docs/03-reference/worker-contract.md`.
- The composition-root constant is `REVIEW_KEY_VERSION`, not `PROMPT_VERSION`.
- The Dockerfile copies `harness/` and `schema/` into the worker image only. The core image does not ship them. The deployment table matches that.
- `AGENTS.md` does not mention the removed names, so it was not edited.

## Issues Encountered

- `docker compose -f deploy/docker-compose.prod.yml config --quiet` did not run: `deploy/.env` is missing, and the file requires `POSTGRES_PASSWORD`, `RABBITMQ_PASSWORD`, and `WORKER_MODELS`. YAML parsed with the `yaml` package and printed `ok`.
- `node .planning/workstreams/runtime/phases/05-docs/check-links.mjs` reports two broken links in `docs/01-concepts/domain-glossary.md` (`../03-reference/finding-fingerprint.md`, lines 5 and 205). That file was not created or edited in this phase (last change `c183d80`). Left unfixed, as the plan requires.
- `docs/03-reference/review-profiles.md` is absent. `review-profiles` does not appear under `docs/` or `README.md`.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Phase 5 success criteria are met: `harness.md` exists from 05-01, `review-profiles.md` is gone and nothing in `docs/` or `README.md` links to it, and the memory bank describes packs, engines, and contract v2.
- Next plan is `06-01` (agent review mode and MCP servers in packs).
- The glossary links above are the only relative-link failures under `docs/`. They are outside this phase.

## Self-Check: PASSED

- Task commits exist: `f56cf5b`, `558019d`, `cd47105`.
- `check-links.mjs` exists and runs. It exits 1 only for the two pre-existing glossary links.
- `.planning/workstreams/core/config.json` was not staged.

---
*Phase: 05-docs*
*Completed: 2026-12-18*
