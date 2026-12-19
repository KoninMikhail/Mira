---
phase: 04-cli-engine
plan: "02"
subsystem: worker
tags: [cli, example, adr, claude-code]

requires:
  - phase: 04-cli-engine
    provides: generic cli runner and pack home/ (04-01)
provides:
  - examples/cli-claude-code worker image and harness
  - generic CLI engine
affects: [05-01, 05-02]

tech-stack:
  added: []
  patterns:
    - "A CLI ships as a worker image FROM the Mira worker image plus a harness pack"
    - "Example CLI flags are documented as unverified for other CLI versions"

key-files:
  created:
    - examples/cli-claude-code/README.md
    - examples/cli-claude-code/Dockerfile
    - examples/cli-claude-code/harness/harness.yml
    - examples/cli-claude-code/harness/claude-code/pack.yml
    - examples/cli-claude-code/harness/claude-code/home/.claude/settings.json
    - src/entrypoints/worker/example-harness.test.ts
    - The decision record was removed when the ADR log was cleared on 2026-12-19.
  modified:

key-decisions:
  - "Claude Code flags and settings.json keys are not verified for every CLI version"
  - "The example image was not built; the Docker daemon was down"

patterns-established:
  - "examples/cli-claude-code copies harness/default and extends it with a cli pack"

requirements-completed: [CLI-04, DOC-01]

duration: 7min
completed: 2026-12-18
---

# Phase 4 Plan 02: Claude Code example and Summary

**A worked Claude Code worker image and harness, and the example harness loads and fits the cli engine.**

## Performance

- **Duration:** 7 min
- **Started:** 2026-12-18T15:55:00Z
- **Completed:** 2026-12-18T16:02:04Z
- **Tasks:** 2 (Task 0 was a gate, no commit)
- **Files modified:** 16

## Accomplishments

- `examples/cli-claude-code/` is a worker image recipe: `FROM` a Mira worker image, Claude Code installed in the image, harness copied to `/app/harness-claude-code`, `WORKER_ENGINE=cli`.
- The example harness defaults to the `claude-code` pack. That pack extends a byte copy of `harness/default/`, runs `claude -p` with the prompt on stdin, and seeds `home/.claude/settings.json`.
- One unit test loads the example and checks `assertHarnessFitsEngine` against `createCliRunner`.
- One generic CLI engine. The decision record was removed when the ADR log was cleared on 2026-12-19.

## Task Commits

1. **Task 1: Claude Code example** - `bbe8659` (docs)
2. **Task 2** - `035879f` (docs)

**Plan metadata:** docs commit that adds this summary

## Files Created/Modified

- `examples/cli-claude-code/README.md` - build and run; flags marked unverified
- `examples/cli-claude-code/Dockerfile` - worker image plus Claude Code and the example harness
- `examples/cli-claude-code/harness/harness.yml` - default pack `claude-code`
- `examples/cli-claude-code/harness/default/` - byte copy of the built-in default pack (7 files)
- `examples/cli-claude-code/harness/claude-code/pack.yml` - cli params
- `examples/cli-claude-code/harness/claude-code/home/.claude/settings.json` - seeded HOME
- `src/entrypoints/worker/example-harness.test.ts` - load and engine fit
- The decision record was removed when the ADR log was cleared on 2026-12-19.

## Tests added

1 test. Suite went 1104 (1103 pass, 1 skipped) at Task 0 to 1105 (1104 pass, 1 skipped).

- `the Claude Code example harness fits the cli engine`: default pack is `claude-code`, engines are `['cli']`, `homeDir` ends with `claude-code/home`, and `assertHarnessFitsEngine` accepts the cli runner.

`npm run typecheck`, `npm run lint`, and `npm test` exited 0 before each task commit.

## Decisions Made

- The README states that the CLI flags and `settings.json` keys were written for one Claude Code version and are not verified for others. No live Claude Code run is claimed.
- `oxfmt` rewrote two YAML strings in `pack.yml` from double quotes to single quotes (`'{{model}}'`, `'1'`). They are still strings. The copied `harness/default/` files were not formatted, so they stay byte-identical to the built-in pack.

## Deviations from Plan

### Auto-fixed Issues

None - plan executed exactly as written.

### Recorded skips

- Docker image build was not run. `docker info` failed: the daemon was not listening on `npipe:////./pipe/dockerDesktopLinuxEngine`. Docker was not installed. Claude Code was not installed.
- `graphify-out/graph.json` was missing. Graphify was not run.
- `.planning/workstreams/runtime/REQUIREMENTS.md` was not edited. CLI-04 and DOC-01 are recorded on this summary. The index checkbox for DOC-01 also covers from Phase 1.

## Threat Flags

| Flag | File | Description |
| --- | --- | --- |
| threat_flag: supply-chain | `examples/cli-claude-code/Dockerfile` | `npm install -g @anthropic-ai/claude-code` is unpinned. The comment says to pin the version that was tested. The image was not built here. |
| threat_flag: process-spawn | `examples/cli-claude-code/harness/claude-code/pack.yml` | The pack runs `claude` with `shell` off. 04-SPEC: the harness is trusted operator configuration. |

## Verification notes

- Task 0 passed: one `cli: (config, env)` in `providers.ts`, `examples/` did not exist, no CLI decision record yet, typecheck, lint, and test exited 0 (1104 tests, 1103 pass, 1 skipped). HEAD was `aebaa01` on `main`.
- The example test failed first with `harness: harness.yml not found`, then passed after the files were added.
- The seven files under `examples/cli-claude-code/harness/default/` match `harness/default/` byte for byte.
- `.planning/workstreams/core/config.json` is still untracked. `src/zz-hook-probe.test.ts` did not appear.
- The decision record was removed when the ADR log was cleared on 2026-12-19.

## Follow-ups for 05-01

- Task 0 expects `examples/cli-claude-code/harness/harness.yml`, a `'cli'` match in `src/config/worker.ts`, and a clean `git status --porcelain docs`.
- `docs/03-reference/harness.md` does not exist yet. The example README already links to it.
- Do not describe the example flags as verified. Do not claim a live Claude Code run.
- 05-01 updates statuses in `. Leave in place.
- `WORKER_LLM_API_KEY` is still required. The example pack passes it as `ANTHROPIC_API_KEY`.

## Self-Check: PASSED

- Task commits on `main`: `bbe8659`, `035879f`.
- `examples/cli-claude-code/README.md`, `examples/cli-claude-code/harness/harness.yml`, `, and `src/entrypoints/worker/example-harness.test.ts` exist.
- `.planning/workstreams/core/config.json` is still untracked.
- 04-SPEC ticks 04-01 and 04-02. ROADMAP marks Phase 4 done. `completed_plans` is 10. Next plan is 05-01.
