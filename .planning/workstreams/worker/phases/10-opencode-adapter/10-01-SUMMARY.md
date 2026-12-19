---
phase: 10-opencode-adapter
plan: "01"
subsystem: llm-adapter
tags: [opencode, sessions-generate, permissions, credential, contract-suite]

requires:
  - phase: 03-llm-workspace
    provides: LlmRunner, LlmError, SecretSource, redactSecrets, and runLlmContractSuite
provides:
  - createOpenCodeRunner on @opencode/sdk 2.5.1 with one host per runner and one session per run
  - OPENCODE_PERMISSIONS, a blanket deny plus explicit denies and no ask rule
  - classifyOpenCodeMessage and toOpenCodeLlmError for SDK failures
  - An opt-in real-host permission and credential test
affects: [10-02]

tech-stack:
  added: []
  patterns:
    - "The SDK is imported only inside createSdkHost and the opt-in test."
    - "npm test injects FakeOpenCodeHost. The real host runs only when MIRA_OPENCODE_IT=1."
    - "The provider key is read from SecretSource and stored with credential.create. The adapter does not write process.env."

key-files:
  created:
    - src/adapters/llm/opencode/errors.ts
    - src/adapters/llm/opencode/errors.test.ts
    - src/adapters/llm/opencode/fakes.ts
    - src/adapters/llm/opencode/host.ts
    - src/adapters/llm/opencode/prompt.ts
    - src/adapters/llm/opencode/prompt.test.ts
    - src/adapters/llm/opencode/opencode-runner.ts
    - src/adapters/llm/opencode/opencode-runner.test.ts
    - src/adapters/llm/opencode/sdk-host.test.ts
    - src/adapters/llm/opencode/index.ts
  modified: []

key-decisions:
  - "Session create and update are the permission inputs this adapter uses. ExperimentalSessionImportInput is not."
  - "A failed host start clears the memo and the scratch directory so the next run retries."
  - "LLM-04 stays open. Provider wiring and the credentialed dry run are 10-02."

patterns-established:
  - "OpenCode service errors are classified from message text because the provider HTTP status is not exposed."
  - "Deadline abort rejects immediately, interrupts the session, and removes it without waiting for the host."

requirements-completed: []

duration: 21min
completed: 2026-12-16
---

# Phase 10 Plan 01: OpenCode Adapter Summary

**OpenCode SDK 2.5.1 adapter with one embedded host, a deny-only session per run, the shared contract suite on a fake host, and a passing opt-in real-host deny check.**

## Performance

- **Duration:** 21 min
- **Started:** 2026-12-16T14:40:00Z
- **Completed:** 2026-12-16T15:00:34Z
- **Tasks:** 5 (preconditions plus 4 implementation tasks)
- **Files modified:** 10

## Accomplishments

- `toOpenCodeLlmError` maps service, client, and missing-session failures onto `LlmError`, redacts secrets, and caps detail at 4000 characters.
- `createOpenCodeRunner` passes all nine `opencode contract:` cases with `FakeOpenCodeHost` and no network call.
- The real host test (`MIRA_OPENCODE_IT=1`) passed in 3.4s: every probed action was `deny`, and `credential.create` left `process.env` unchanged.

## Real-host test

`node --test src/adapters/llm/opencode/sdk-host.test.ts` with `MIRA_OPENCODE_IT=1` passed (`duration_ms` 3688). `permission.create` returned `effect: 'deny'` for `shell`, `edit`, `webfetch`, `websearch`, `external_directory`, and `read`. `credential.create` with `integrationID: 'anthropic'` resolved. The `process.env` snapshot matched the snapshot taken before the call, and no value contained the fixture key. The test creates a session and does not call a model. Without the variable, `npm test` reports the test as skipped.

## Task Commits

Each task was committed atomically:

1. **Task 1: Error classification and mapping** - `aad6486` (feat)
2. **Task 2: Prompt flattening, usage mapping, host port** - `680a508` (feat)
3. **Task 3: Fake host and createOpenCodeRunner with the contract suite** - `89efe07` (feat)
4. **Task 4: Opt-in real-host permission and credential test** - `77667e3` (test)

Task 0 was the precondition check. It matched, with the accepted check 10 deviation below, and has no commit.

**Plan metadata:** this summary commit (docs)

_Note: TDD tasks may have multiple commits (test → feat → refactor)_

## Files Created/Modified

- `src/adapters/llm/opencode/errors.ts` - `classifyOpenCodeMessage` and `toOpenCodeLlmError`
- `src/adapters/llm/opencode/errors.test.ts` - the 10-SPEC error table
- `src/adapters/llm/opencode/fakes.ts` - SDK-shaped errors and `FakeOpenCodeHost`
- `src/adapters/llm/opencode/host.ts` - `OpenCodeHost`, `OPENCODE_PERMISSIONS`, `createSdkHost`
- `src/adapters/llm/opencode/prompt.ts` - `buildPrompt` and `mapUsage`
- `src/adapters/llm/opencode/prompt.test.ts` - prompt, usage, and permission-set checks
- `src/adapters/llm/opencode/opencode-runner.ts` - `createOpenCodeRunner`
- `src/adapters/llm/opencode/opencode-runner.test.ts` - contract suite and runner cases
- `src/adapters/llm/opencode/sdk-host.test.ts` - opt-in real-host deny and credential check
- `src/adapters/llm/opencode/index.ts` - public exports
- `10-SPEC.md` - 10-01 checked; 10-02 left open

## Decisions Made

- The host port uses method syntax. `OpenCode.Interface` is assignable to `OpenCodeHost` without a cast.
- `requirements-completed` is empty. LLM-04 also covers provider wiring and the dry run in 10-02.
- Runner tests share one scratch directory and run serially, so a directory listing is not raced by another case.

## Deviations from Plan

### Auto-fixed Issues

**1. [Accepted precondition] Task 0 check 10 finds three permission fields**

- **Found during:** Task 0
- **Issue:** `rg 'readonly permissions?: ReadonlyArray'` in `node_modules/@opencode/client/dist/promise/generated/types.d.ts` returns three matches, not two. Line 4851 is `SessionCreateInput`, line 4902 is `SessionUpdateInput`, and line 5394 is `ExperimentalSessionImportInput.info`.
- **Fix:** None in code. Create and update are the session API this plan uses. The adapter is not built on `ExperimentalSessionImportInput`. The execution instruction accepts this mismatch.
- **Files modified:** none
- **Verification:** the same `rg` command, run through `node:child_process` `spawnSync`
- **Commit:** none

**2. [Rule 3 - Blocking] oxlint rejects `() => undefined`**

- **Found during:** Task 3
- **Issue:** `unicorn/no-useless-undefined` errors on `.catch(() => undefined)`, which the plan uses to swallow late rejections.
- **Fix:** `ignoreFailure()` is an empty function passed to `.catch`. The promise still settles and the rejection is handled.
- **Files modified:** `src/adapters/llm/opencode/opencode-runner.ts`
- **Verification:** `npm run lint` exits 0
- **Commit:** `89efe07`

**3. [Rule 1 - Bug] Shared scratch directory is unsafe under parallel node:test**

- **Found during:** Task 3
- **Issue:** `node:test` runs tests in a file concurrently. The lazy-host check asserts that `scratchRoot` has no `mira-opencode-*` entry, which fails if another test has created one.
- **Fix:** The runner tests live in `describe('opencode runner', { concurrency: false })`.
- **Files modified:** `src/adapters/llm/opencode/opencode-runner.test.ts`
- **Verification:** `npm test` three times, 1145 passed and 0 failed each time. The abort cases stayed under 130 ms.
- **Commit:** `89efe07`

**4. [Rule 3 - Blocking] `findLast` needed an explicit result type**

- **Found during:** Task 2
- **Issue:** `const last = OPENCODE_PERMISSIONS.findLast(...)` is TS7022, a circular implicit `any`.
- **Fix:** The result is annotated `OpenCodePermissionRule | undefined`. The call is still `findLast`.
- **Files modified:** `src/adapters/llm/opencode/prompt.test.ts`
- **Verification:** `npm run typecheck` exits 0
- **Commit:** `680a508`

**Total deviations:** 1 accepted precondition, 3 auto-fixed (1 lint blocker, 1 flaky-test isolation, 1 type annotation). **Impact:** the spec behavior is unchanged. The extra permission field is an import payload and is not used.

## TDD Gate Compliance

Each implementation task was red first (`ERR_MODULE_NOT_FOUND`), then green. The plan's `<done>` lines name one commit per task, so there is no separate `test(10-01)` commit. Task 4's commit is the `test(llm)` line the plan names.

## Authentication Gates

None

## Issues Encountered

None

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Ready for 10-02 (provider wiring, docs, OD-5 and the credentialed dry run). This execution did not start it.
- `src/entrypoints/worker/providers.ts` was not edited. Cursor and Anthropic stay wired. `createLlmRunner` still throws "is not available yet" for `opencode`.
- Final checks: `npm run typecheck`, `npm run lint`, and `npm test` exited 0 (1145 passed, 1 skipped). The nine `opencode contract:` tests passed. Production sources have no `process.env` use and no `effect: 'ask'`. The only `@opencode/sdk` loads are the dynamic imports in `host.ts` and `sdk-host.test.ts`.

### Plan boundary

`STATE.md` and `ROADMAP.md` were not edited. 10-02 was not checked.

## Known Stubs

None

## Self-Check: PASSED

- Files listed under key-files exist on disk.
- Commits `aad6486`, `680a508`, `89efe07`, and `77667e3` are in `git log`.

---

*Phase: 10-opencode-adapter*
*Completed: 2026-12-16*
