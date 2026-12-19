---
phase: 01-remove-inline-model
plan: "03"
subsystem: config
tags: [ports, config, secrets, breaking-change]

requires:
  - phase: 01-remove-inline-model
    provides: dispatch-only review and assistant paths from plan 01-02
provides:
  - Core ports have no review or assistant engine
  - loadConfig and secret rotation are GitLab-only
  - Env docs keep LLM_* only as the dev worker mapping
affects: [core-phase-2, core-phase-4]

tech-stack:
  added: []
  patterns:
    - "MiraConfig is gitlab settings only"
    - "ROTATABLE_KEYS is GITLAB_TOKEN"
    - "Legacy engine types stay in src/adapters/engine/legacy-ports.ts until Phase 2"

key-files:
  created:
    - src/config/config.test.ts
  modified:
    - src/core/ports/index.ts
    - src/core/ports/fakes.ts
    - src/config/index.ts
    - src/config/runtime-secrets.ts
    - .env.example
    - docs/03-reference/environment.md

key-decisions:
  - "Task 0 comment and worker-field grep hits were waived and left in place"
  - "RM-01 is not marked complete: the dev-stack dry-run was not run"
  - "Phase 0 was not marked complete and worker STATE current_phase was not changed"

patterns-established:
  - "Pattern: core roles ignore LLM_* ; the dev compose worker maps them to WORKER_LLM_*"

requirements-completed: []

duration: 13min
completed: 2026-12-16
---

# Phase 1 Plan 03: Remove engine ports and core LLM settings Summary

**Core no longer has an engine port or an LLM config; GitLab is the only startup secret, and the model key is rejected by secret rotation**

## Performance

- **Duration:** 13 min
- **Started:** 2026-12-16T17:15:00Z
- **Completed:** 2026-12-16T17:28:00Z
- **Tasks:** 4 executed (Tasks 1, 2, 3, and this summary). Task 0 was already accepted. Task 4 was not run.
- **Files modified:** 16

## Accomplishments

- `ReviewEngine`, `AssistantEngine`, `AssistantRequest`, and `AssistantThreadMessage` are gone from `src/core/ports`, along with `FakeReviewEngine` and `FakeAssistantEngine`.
- `loadConfig` returns GitLab settings only. `PUT /admin/secrets` accepts `GITLAB_TOKEN` and returns 400 `unknown key: LLM_API_KEY`.
- `.env.example` and the env docs keep `LLM_*` for the dev worker mapping and say core roles do not read them.

## Task Commits

1. **Task 1: Delete the engine ports and fakes from core** - `0e09e19` (refactor)
2. **Task 2: Core configuration and secret rotation without LLM_*** - `2f5ff2b` (refactor)
3. **Task 3: Env template and docs** - `b0d7c8a` (docs)
4. **Comment fix so the acceptance grep does not cite the deleted helper** - `1c02999` (docs)

**Plan metadata:** this commit (`docs(planning): summarize removal of the inline model path`)

## Files Created/Modified

- `src/core/ports/index.ts` - engine port types removed
- `src/core/ports/fakes.ts` - engine fakes removed
- `src/core/ports/ports.test.ts` - FakeReviewEngine test removed
- `src/config/index.ts` - `MiraConfig` is GitLab only
- `src/config/llm.ts` - deleted
- `src/config/llm.test.ts` - deleted
- `src/config/llm-config.test.ts` - replaced by `src/config/config.test.ts`
- `src/config/runtime-secrets.ts` - rotatable key is `GITLAB_TOKEN`
- `src/config/runtime-secrets.test.ts` - GitLab rotation cases
- `src/entrypoints/api/admin-secrets.test.ts` - `LLM_API_KEY` returns 400
- `.env.example` - worker-only model comment, `MIRA_STORE=postgres`, execution mode lines removed
- `docs/03-reference/environment.md` - required env is GitLab; secret HTTP docs match
- `docs/04-architecture/worker-layer.md` - inline and shadow described as removed
- `docs/05-operations/worker-cutover.md` - cutover status note
- `docs/_ai/architecture.md` - model key rotates by worker redeploy
- `deploy/docker-compose.yml` - stale-file header
- `src/adapters/engine/http/openai-chat-engine.ts` - comment no longer names `readLlmSettings`

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Restaged Task 2 after `git add` aborted**
- **Found during:** Task 2 commit
- **Issue:** `git add` included `src/config/llm.ts` after `git rm` had already staged the deletion, aborted, and the first commit contained only the deletions and a 100% rename of the old config test. That commit did not typecheck.
- **Fix:** `git reset --soft HEAD~1` on the unpushed commit `7121b38`, then one commit of the full Task 2 diff. The subject and `BREAKING CHANGE` footer are on `2f5ff2b`.
- **Files modified:** the Task 2 file list
- **Commit:** `2f5ff2b`

**2. [Rule 1 - Bug] Removed a comment that named a deleted function**
- **Found during:** Acceptance grep before this summary
- **Issue:** `src/adapters/engine/http/openai-chat-engine.ts` still said callers use `readLlmSettings`. That name is deleted, and the SPEC grep treats it as a hit.
- **Fix:** The comment now says the caller passes address, key, and model.
- **Files modified:** `src/adapters/engine/http/openai-chat-engine.ts`
- **Commit:** `1c02999`

### Left as specified

- The operator MCP comment that says it never calls `ReviewEngine` or `AssistantEngine` stays.
- Worker fields `llmBaseUrl`, `llmKeyEnv`, `WORKER_LLM_*`, and `FORBIDDEN_WORKER_ENV` entry `LLM_API_KEY` stay. `LLM_FAILURE` in the worker runtime stays.
- Task 2's `LLM_` grep therefore still matches those worker symbols and the MCP child comment in `src/adapters/tools/mcp/connect-mcp.ts`.
- `docs/03-reference/environment.md` still contains `LLM_API_KEY` in the worker forbid sentence and inside `WORKER_LLM_API_KEY`. The admin sentence is the one that says 400.
- The opening sentence of that env doc no longer says the model key rotates through `PUT /admin/secrets`. The plan stated that fact for `docs/_ai/architecture.md`; the same sentence in the env doc was updated so the two pages agree.
- `MIRA_WORKER_*` rows stay in the env doc. The `MIRA_EXECUTION` rows were replaced by the removal sentence.

### Not run

**Task 4 (dev stack)** was not executed. The orchestrator forbade `docker compose down` and container restarts. No review, describe, reply, or blank-`LLM_*` boot was recorded. RM-01 is not marked complete.

## TDD Gate Compliance

The plan frontmatter is `type: tdd` and Tasks 1 and 2 set `tdd="true"`. Each `<done>` line requires one commit subject. There is no separate `test(...)` commit before a `feat(...)` commit. The deleted tests and the new GitLab-only tests are in the same commits as the code.

## Test counts

| Point | Tests | Pass | Fail | Skipped |
| --- | ---: | ---: | ---: | ---: |
| Before 01-01 (01-01 Task 0) | 1148 | 1147 | 0 | 1 |
| After 01-02 | 1107 | 1106 | 0 | 1 |
| After 01-03 Task 1 | 1106 | 1105 | 0 | 1 |
| After 01-03 Tasks 2 and 3 | 1103 | 1102 | 0 | 1 |

`npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` exited 0 after the code tasks. Build is `tsc -p tsconfig.json`.

## Acceptance greps

`rg -n "ReviewEngine|AssistantEngine|AssistantRequest|AssistantThreadMessage|ToolCatalog|createEngine|contextBuilder" src/core` — no match.

`rg -n "adapters/engine" src/core src/entrypoints/main.ts` — no match.

`rg` of the same engine names under `src/core/ports` — no match.

`rg -n "MIRA_EXECUTION_PROJECTS|executionModeFor|ExecutionMode|recordShadow|shadow-recorded|abandonOpen|createChatEngine|readLlmSettings" src` — only the rejection in `src/config/execution.ts` and `src/config/execution.test.ts`:

```
src/config/execution.ts:33:  const raw = env['MIRA_EXECUTION_PROJECTS'];
src/config/execution.ts:41:    'MIRA_EXECUTION_PROJECTS is no longer supported: every project uses the worker; unset it',
src/config/execution.test.ts:57:    () => readExecutionSettings({ MIRA_EXECUTION_PROJECTS: 'group/app' }),
src/config/execution.test.ts:59:      'MIRA_EXECUTION_PROJECTS is no longer supported: every project uses the worker; unset it',
src/config/execution.test.ts:65:  assert.deepEqual(readExecutionSettings({ MIRA_EXECUTION_PROJECTS: ' , ' }), DEFAULTS);
```

## Follow-ups

- Phase 2 deletes `src/adapters/engine/**`, including `legacy-ports.ts`.
- Phase 4: per-service env in the prod compose file, and the memory bank beyond the one line updated here.
- Dev-stack dry-run from Task 4 (blank `LLM_*` on api, poller, and orchestrator; review, describe, reply; `LLM_API_KEY` 400; `MIRA_EXECUTION=inline` fails).
- The `ROLE` table in `docs/03-reference/environment.md` still describes behavior "when `MIRA_EXECUTION` is not `inline`".

## Known Stubs

None.

## Authentication Gates

None.

## Issues Encountered

None in the test runs. The incomplete Task 2 commit was replaced before it left this machine (see Deviations).

## User Setup Required

None for this commit. Operators rotate the model key by redeploying the worker secret, not via `PUT /admin/secrets`.

## Next Phase Readiness

Code for Phase 1 plans 01-01 through 01-03 is on `main`. Phase 2 can start. RM-01 stays open until the dev-stack check is recorded. Phase 0 was not marked complete. Worker `STATE.md` `current_phase` was not changed.

## Self-Check: PASSED

- FOUND: `src/config/config.test.ts`
- ABSENT: `src/config/llm.ts`
- ABSENT: `src/config/llm.test.ts`
- ABSENT: `src/config/llm-config.test.ts`
- FOUND: `0e09e19`
- FOUND: `2f5ff2b`
- FOUND: `b0d7c8a`
- FOUND: `1c02999`
- Engine ports are absent from `src/core/ports`
---
*Phase: 01-remove-inline-model*
*Completed: 2026-12-16*
