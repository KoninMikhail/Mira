---
phase: 04-images-docs
plan: "03"
subsystem: docs
tags: [adr, docs, worker, core, memory-bank]

requires:
  - phase: 04-02
    provides: split images, prod compose, worker file secrets
provides:
  - The decision record was removed when the ADR log was cleared on 2026-12-19.
  - Architecture, reference, and operations docs describe worker-owned execution
  - Memory bank matches the core/worker split
affects: []

tech-stack:
  added: []
  patterns:
    - "Core dispatches and publishes. The worker checks out, calls the model, aggregates, and normalizes."
    - "Frozen ADR bodies stay as history. Living docs do not name the retired CLI key."

key-files:
  created:
    - .planning/workstreams/core/milestones/v1.0-phases/04-images-docs/04-03-SUMMARY.md
  modified:
    - The decision record was removed when the ADR log was cleared on 2026-12-19.
    - docs/04-architecture/worker-layer.md
    - docs/04-architecture/overview.md
    - docs/04-architecture/review-pipeline.md
    - docs/03-reference/ports.md
    - docs/03-reference/environment.md
    - docs/05-operations/deployment.md
    - docs/05-operations/security.md
    - docs/_ai/architecture.md
    - docs/_ai/codebase-map.md
    - docs/_ai/tech-stack.md

key-decisions:
  - "The decision record was removed when the ADR log was cleared on 2026-12-19."
  - "Living docs say core dispatches a review command and the worker executes it. Production cutover was not claimed."
  - "Phase 0 stays open. Worker STATE current_phase was not changed. Core STATE stays blocked at 0/5 phases."

patterns-established:
  - "Supersede an ADR with the 004 header: Status Superseded, then a Superseded-by blockquote, and the README status cell."

requirements-completed: [RM-05]

duration: 19min
completed: 2026-12-16
---

# Phase 4 Plan 03: Docs After the Split Summary

** are superseded, and the living docs describe core dispatch with worker-owned checkout, model call, aggregate, and normalize.**

## Performance

- **Duration:** 19 min
- **Started:** 2026-12-16T18:48:00Z
- **Completed:** 2026-12-16T19:06:52Z
- **Tasks:** 5 (Task 0 recorded, Tasks 1–4 done)
- **Files modified:** 29 docs, plus this summary

## Accomplishments

- The decision record was removed when the ADR log was cleared on 2026-12-19.
- `worker-layer.md` is the live design. Overview, the review pipeline, ports, and environment describe worker-owned execution. Core keeps dispatch, the review key, and publication.
- Operations docs describe the two images, `ROLE=api|poller|orchestrator`, and the worker file secret. Core does not hold the model key.
- The memory bank (`architecture`, `codebase-map`, `tech-stack`) matches that split and keeps the oxlint-only check commands and the `src/shared/` helpers that were already in the working tree.

## Task Commits

Each task was committed atomically:

1. **Task 1: Supersede ** - `3c82df1` (docs)
2. **Task 2: Architecture and reference docs** - `f554f06` (docs)
3. **Task 3: Operations docs** - `f5105f9` (docs)
4. **Task 4: Memory bank** - `eb891c5` (docs)
5. **Verification: living guides** - `1804a27` (docs)

**Plan metadata:** this commit (docs)

## Files Created/Modified

- The decision record was removed when the ADR log was cleared on 2026-12-19.
- `docs/04-architecture/worker-layer.md` - live design; core dispatches, worker executes
- `docs/04-architecture/overview.md` - pipeline, tree, and roles
- `docs/04-architecture/review-pipeline.md` - dispatch then worker execution; core still owns the key
- `docs/03-reference/ports.md` - `ReviewEngine`, `AssistantEngine`, and `ToolCatalog` removed
- `docs/03-reference/environment.md` - `ROLE=worker` rejected; worker env is the worker image
- `docs/05-operations/deployment.md` - two images, prod compose, scale the worker image
- `docs/05-operations/security.md` - worker file secret; checkout only on the worker image
- `docs/_ai/architecture.md`, `codebase-map.md`, `tech-stack.md` - memory bank
- Living guides in the verification commit - onboarding, roadmap, requirements, glossary, finding schema, profiles, performance, local development

## Decisions Made

- Supersede headers copy. The previous "Supersedes …" line on 023 stays.
- Frozen ADR bodies were not rewritten (`.cursor/rules/adr.mdc`).
- `deploy/docker-compose.yml` is named once, as a file that was removed.
- Phase 0 was not marked complete. Worker `STATE.md` was not edited. The roadmap phase checkboxes stay open. Core STATE stays `blocked` and `0/5`. This does not undo the code or the docs.
- Production cutover was not claimed. Prod compose is described as the file in the repo.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical] Path search covered more files than `<files>`**

- **Found during:** Task 2 verification
- **Issue:** The task search of `docs/04-architecture`, `docs/03-reference`, and `docs/01-concepts` still hit `decomposition-context-budget.md`, `cli.md`, `integrations-api.md`, and `review-profiles.md`.
- **Fix:** Those living pages now point at `src/worker/` and `src/adapters/llm/` or `src/adapters/workspace/git/`.
- **Files modified:** the four files above, plus `docs/03-reference/README.md` and one line in `docs/02-guides/performance-scaling.md`
- **Verification:** the path search matches only ADR bodies
- **Commit:** `f554f06`

**2. [Rule 2 - Missing critical] Memory-bank search includes `integrations.md`**

- **Found during:** Task 4
- **Issue:** `docs/_ai/integrations.md` still named `src/adapters/engine/http/`.
- **Fix:** The digest now names `src/adapters/llm/` and the worker key file.
- **Commit:** `eb891c5`

**3. [Rule 1 - Bug] Plan-level `cursor-agent` / `CURSOR_API_KEY` search**

- **Found during:** Plan verification
- **Issue:** Living guides still told operators to install the CLI and rotate `CURSOR_API_KEY`.
- **Fix:** Those guides now describe the worker image and `GITLAB_TOKEN` rotation. ADR bodies were left unchanged.
- **Commit:** `1804a27`

**4. [Pre-existing working tree] Local-development lint wording**

- **Found during:** Task verification commit
- **Issue:** `docs/02-guides/local-development.md` already described oxlint-only commands, matching `tech-stack.md`.
- **Fix:** That wording was kept when the Cursor key example was replaced. It was not reverted.
- **Commit:** `1804a27`

**Total deviations:** 4. **Impact:** The docs match the split. Historical ADRs still mention the old CLI, on purpose.

## Issues Encountered

None during the edits. `npm run typecheck`, `npm run lint`, and `npm test` were green before every commit (978 pass, 1 skipped, 0 fail).

## User Setup Required

None.

## Authentication Gates

None.

## Verification

- Task 0 matched: Dockerfile `AS core` and `AS worker`; prod compose `target: core`; exist; 023 and 027 were `Accepted` before the edit; has the supersede blockquote; `src/core/context` and `src/adapters/engine` are absent; `src/worker` and `src/adapters/llm` exist.
- After the commits: 023 and 027 status lines are `Superseded`, each with one `Superseded by` line.
- `src/core/context|adapters/engine|core/partition|core/aggregate|core/normalize` in `docs/` matches only ADR bodies (002, 004, 029).
- `target architecture` and `not in code yet` have no matches in `docs/`.
- `CURSOR_API_KEY|cursor-agent` in `docs/` matches only frozen ADR bodies.
- `docs/05-operations` matches `docker-compose.yml` once: the sentence that the single-file compose was removed.
- `ReviewEngine` and `AssistantEngine` have no matches in `docs/03-reference/ports.md`.

## Dirty tree left untouched

Not staged: `package.json`, `package-lock.json`, deleted `eslint.config.mjs`, `scripts/lint/prefer-object-truthiness*`, `scripts/lint/run.mjs`, `scripts/lint/simplify-boolean-ternary.mjs`, `tsconfig.lint.json`, untracked `.cursor/rules/graphify.mdc`, untracked `src/shared/`. `codebase-map.md` lists `src/shared/` because that tree is on disk; the directory itself is still untracked.

## Deferred Issues

- Frozen ADR bodies still name `cursor-agent` and `CURSOR_API_KEY`. Rewriting them would violate `adr.mdc`.
- Core `ROADMAP.md` phase checkboxes stay open. The roadmap header still blocks phases 0–2 and 4 on worker Phase 7. Phase 0 has no summary and was not marked complete.
- Worker `STATE.md` `current_phase` was not changed.
- This plan does not claim a production cutover.

## Known Stubs

None.

## Threat Flags

None. Documentation only. No new endpoint, secret, or schema.

## Next Phase Readiness

Phase 4 plans 04-01, 04-02, and 04-03 are committed. Phase 0 remains open. Do not treat the roadmap phase box as closed.

## Self-Check: PASSED

- `04-03-SUMMARY.md` is in this phase directory.
- Commits present: `3c82df1`, `f554f06`, `f5105f9`, `eb891c5`, `1804a27`.
- headers are `Superseded`. The path and CLI searches match the verification section above.
