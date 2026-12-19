---
phase: 04-cli-engine
plan: "01"
subsystem: worker
tags: [cli, harness, home, engine]

requires:
  - phase: 03-engines
    provides: WORKER_ENGINE factory map and pack params (03-02)
provides:
  - pack home/ digest, inheritance, and LlmTask.homeDir
  - generic cli runner (argv, stdin, stdout, fresh HOME)
  - WORKER_ENGINE=cli
affects: [04-02]

tech-stack:
  added: []
  patterns:
    - "home/ is hashed as sorted relative path plus sha256 of file bytes, then inherited from the nearest pack"
    - "cli spawns params.command with shell false; the child env is an allowlist"

key-files:
  created:
    - src/adapters/llm/cli/cli-runner.ts
    - src/adapters/llm/cli/cli-runner.test.ts
    - src/adapters/llm/cli/index.ts
    - src/adapters/llm/cli/testdata/fake-cli.mjs
    - src/entrypoints/worker/cli-engine.test.ts
  modified:
    - src/worker/ports/harness.ts
    - src/worker/ports/llm.ts
    - src/worker/harness/revision.ts
    - src/worker/harness/build-catalog.ts
    - src/adapters/harness/fs/read-harness-tree.ts
    - src/config/worker.ts
    - src/entrypoints/worker/providers.ts

key-decisions:
  - "PATH and SYSTEMROOT are read from the host env case-insensitively"
  - "Factory keys sort as anthropic, cli, cursor, openai, opencode"

patterns-established:
  - "A pack home directory is optional, inherited, and part of the revision"
  - "ENGINE_FACTORIES.cli builds createCliRunner with scratch root workspaceRoot/cli-runs"

requirements-completed: [CLI-01, CLI-02, CLI-03]

duration: 17min
completed: 2026-12-18
---

# Phase 4 Plan 01: CLI engine and pack home Summary

**A pack `home/` directory is digested and copied onto the task, and `WORKER_ENGINE=cli` runs any command-line agent from pack params without a shell.**

## Performance

- **Duration:** 17 min
- **Started:** 2026-12-18T15:36:00Z
- **Completed:** 2026-12-18T15:53:11Z
- **Tasks:** 3 (Task 0 was a gate, no commit)
- **Files modified:** 21

## Accomplishments

- `readHome` hashes every regular file under `<pack>/home` (relative path with `/`, sha256 of bytes, sorted) and rejects a non-directory or a tree over 16 MiB.
- The digest is inherited from the nearest pack with `home/`, stored on `HarnessPack.homeDir`, included in the revision, and copied onto `LlmTask.homeDir` by the review and assistant handlers.
- `createCliRunner` spawns `params.command` with `shell: false`, writes the prompt to stdin, reads stdout, and removes the per-run directory. The child gets PATH, HOME, LANG, SYSTEMROOT on Windows, `params.env`, and the key under `params.keyEnv`.
- `WORKER_ENGINE=cli` is accepted without a base URL. `ENGINE_FACTORIES.cli` builds the runner. One review command succeeds through `executeCommand` and the fake CLI.

## Task Commits

1. **Task 1: Pack home directory** - `6d60c89` (feat)
2. **Task 2: The cli runner** - `2781e7c` (feat)
3. **Task 3: WORKER_ENGINE=cli and an end-to-end test** - `6761974` (feat)

**Plan metadata:** docs commit that adds this summary

## Files Created/Modified

- `src/worker/ports/harness.ts` - `RawPack.home`, `HarnessPack.homeDir`
- `src/worker/ports/llm.ts` - `LlmTask.homeDir`
- `src/worker/harness/revision.ts` - hash `home` digest
- `src/worker/harness/revision.test.ts` - three revisions for d1, d2, and none
- `src/worker/harness/build-catalog.ts` - nearest home wins
- `src/worker/harness/build-catalog.test.ts` - inherit, override, omit
- `src/adapters/harness/fs/read-harness-tree.ts` - read and digest `home/`
- `src/adapters/harness/fs/read-harness-tree.test.ts` - digest stability, missing home, file rejected
- `src/worker/testing/fakes.ts` - `testHarnessPack({ homeDir })`
- `src/worker/handlers/review/handle-review.ts` - copy `homeDir` onto the task
- `src/worker/handlers/review/handle-review.test.ts` - present and absent `homeDir`
- `src/worker/handlers/assistant-prompt.ts` - copy `homeDir` onto the task
- `src/adapters/llm/cli/cli-runner.ts` - generic runner
- `src/adapters/llm/cli/cli-runner.test.ts` - echo, env, key, seed, cleanup, errors, params
- `src/adapters/llm/cli/index.ts` - public exports
- `src/adapters/llm/cli/testdata/fake-cli.mjs` - test double
- `src/config/worker.ts` - `WorkerEngine` includes `cli`
- `src/config/worker.test.ts` - cli without a base URL; error text lists cli
- `src/entrypoints/worker/providers.ts` - `ENGINE_FACTORIES.cli`
- `src/entrypoints/worker/providers.test.ts` - sorted keys and cli runner name
- `src/entrypoints/worker/cli-engine.test.ts` - review through `executeCommand`

## Tests added

25 tests. Suite went 1079 (1078 pass, 1 skipped) at Task 0 to 1104 (1103 pass, 1 skipped).

- Home: digest is 64 hex chars and changes when a file changes; no `home/` omits the field; a file named `home` is `harness: pack "p": home must be a directory`; child inherits `/h/base` and an own home wins; revision differs for `d1`, `d2`, and none; the review task gets `homeDir` only when the pack has one.
- CLI: name and capabilities; echo of model, stdin `SYS\n\nUSER`, home, and scratch cwd; checkout vs scratch cwd; env allowlist; key only under `keyEnv`; home seed leaves the source unchanged; run dir removed; stderr redacts the key; deadline, abort, already aborted, 4 MiB cap, missing binary; every param-problem row.
- Wiring: `WORKER_ENGINE=cli` without a base URL; sorted factories `anthropic`, `cli`, `cursor`, `openai`, `opencode`; a review with an empty findings reply succeeds, adapter `cli`, revision `test@00000000`.

`npm run typecheck`, `npm run lint`, and `npm test` exited 0 before each task commit. Task 3 also ran `npm run build` (exit 0). `rg` for `shell: true` under `src` has no match.

## Decisions Made

- `redactSecrets(text, secrets)` matches the expected signature. The runner calls it with the key, or with `[]` when there is no key.
- On Windows the worker's `env` is `{ ...process.env }`, so the keys are `path` and `SystemRoot`. The runner resolves PATH and SYSTEMROOT case-insensitively and still exports them as `PATH` and `SYSTEMROOT`.
- `Object.keys(ENGINE_FACTORIES).sort()` is `anthropic`, `cli`, `cursor`, `openai`, `opencode`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Case-insensitive PATH and SYSTEMROOT**

- **Found during:** Task 2
- **Issue:** The plan reads `hostEnv['PATH']` and `hostEnv['SYSTEMROOT']`. After `{ ...process.env }` those keys are `path` and `SystemRoot`, so the child got an empty PATH and no SYSTEMROOT. Node on Windows needs SYSTEMROOT.
- **Fix:** `hostValue` finds the key case-insensitively. The env test asserts `SYSTEMROOT` on win32.
- **Files modified:** `src/adapters/llm/cli/cli-runner.ts`, `src/adapters/llm/cli/cli-runner.test.ts`
- **Commit:** `2781e7c`

**2. [Rule 3 - Blocking] oxlint on the runner and the fake CLI**

- **Found during:** Task 2
- **Issue:** `unicorn/no-useless-undefined` rejected `() => undefined`. `unicorn/switch-case-braces` requires braces.
- **Fix:** Switch cases use braces. The hang timer and the stdin error handler use empty blocks. Behavior is unchanged.
- **Files modified:** `src/adapters/llm/cli/cli-runner.ts`, `src/adapters/llm/cli/testdata/fake-cli.mjs`
- **Commit:** `2781e7c`

**3. [Rule 1 - Bug] Factory key order**

- **Found during:** Task 3
- **Issue:** The plan listed `opencode` before `openai`. `Array.prototype.sort` places `openai` first. The task context states the same order.
- **Fix:** The assertion expects `['anthropic', 'cli', 'cursor', 'openai', 'opencode']`.
- **Files modified:** `src/entrypoints/worker/providers.test.ts`
- **Commit:** `6761974`

**4. [Rule 2 - Missing] End-to-end review must call the CLI**

- **Found during:** Task 3
- **Issue:** `handle-review.test.ts` has no model reply for a successful review with no findings. An empty workspace diff produces zero units, so the handler never calls the runner.
- **Fix:** The reply is `{"verdict":"ok","summary":"S","findings":[]}`, which the findings schema accepts. The fake workspace diff is `src/parser.ts`, the sample command's changed file, so the runner runs.
- **Files modified:** `src/entrypoints/worker/cli-engine.test.ts`
- **Commit:** `6761974`

## Threat Flags

| Flag | File | Description |
| --- | --- | --- |
| threat_flag: process-spawn | `src/adapters/llm/cli/cli-runner.ts` | Spawns `params.command` with `shell: false` and copies pack `home/` into the child HOME. 04-SPEC decision 7: the harness is trusted operator configuration. |

## Verification notes

- Task 0 passed: `ENGINE_FACTORIES` is in `providers.ts`, `harness/deepseek/pack.yml` exists, `redactSecrets(text: string, secrets: readonly string[]) => string`, `SecretSource.read(): string`, Node v26.15.0, and typecheck, lint, and test exited 0 (1079 tests, 1078 pass, 1 skipped).
- `graphify-out/graph.json` was missing. Graphify was not run.
- `9f92b8e` and `e0f5555` (`docs(agents)`) landed on `main` during this plan. They were not reverted and not restaged.
- `.planning/workstreams/core/config.json` is still untracked. `src/zz-hook-probe.test.ts` did not appear.
- No tracked file was deleted.

## Follow-ups for 04-02

- Ship `examples/cli-claude-code/` and `. Do not rebuild the runner or the pack home reader.
- Claude Code flags in that example are still unverified.
- The built-in `deepseek` pack stays `engines: [openai]`. A cli worker skips it at startup. The default pack still has no `engines` and empty params.
- `WORKER_LLM_API_KEY` is still required. A CLI that does not set `keyEnv` ignores it.

## Self-Check: PASSED

- Task commits on `main`: `6d60c89`, `2781e7c`, `6761974`.
- `src/adapters/llm/cli/cli-runner.ts`, `src/adapters/llm/cli/testdata/fake-cli.mjs`, and `src/entrypoints/worker/cli-engine.test.ts` exist.
- `.planning/workstreams/core/config.json` is still untracked.
- 04-SPEC ticks 04-01 only. Phase 4 is not marked done. `completed_plans` is 9. Next plan is 04-02.
