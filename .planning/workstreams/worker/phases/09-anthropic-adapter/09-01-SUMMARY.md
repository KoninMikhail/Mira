---
phase: 09-anthropic-adapter
plan: "01"
subsystem: llm-adapter
tags: [anthropic, messages-api, tool-loop, llm-error, contract-suite]

requires:
  - phase: 03-llm-workspace
    provides: LlmRunner, LlmError, runLlmContractSuite, OpenAiFake, and the openai adapter shape
provides:
  - toLlmError and KeyReadError for Anthropic SDK failures
  - createAnthropicRunner on @anthropic-ai/sdk 1.21.0 with the shared contract suite
  - A WorkerToolCatalog loop using tool_use and tool_result blocks
affects: [09-02]

tech-stack:
  added: []
  patterns:
    - "One Anthropic client per runner, maxRetries 0, logLevel warn, baseURL always set."
    - "The apiKey function reads SecretSource on every request and throws KeyReadError."
    - "Tool limits are private copies: 8 rounds and 32 KiB. The adapter does not import openai/."

key-files:
  created:
    - src/adapters/llm/anthropic/errors.ts
    - src/adapters/llm/anthropic/errors.test.ts
    - src/adapters/llm/anthropic/anthropic-fake.ts
    - src/adapters/llm/anthropic/anthropic-runner.ts
    - src/adapters/llm/anthropic/anthropic-runner.test.ts
    - src/adapters/llm/anthropic/anthropic-tools.test.ts
    - src/adapters/llm/anthropic/index.ts
  modified: []

key-decisions:
  - "LlmError always defines status, so rows without a status delete that key. Same approach as the cursor adapter."
  - "Row 19 matches the SDK text exactly: status, body message, and type."
  - "LLM-03 stays open. Provider wiring and the credentialed dry run are 09-02."

patterns-established:
  - "Anthropic HTTP errors are classified by APIError.status, not by subclass."
  - "A 400 whose message contains output_config is resent once without output_config, and the flag stays off."

requirements-completed: []

duration: 30min
completed: 2026-12-16
---

# Phase 9 Plan 01: Anthropic Adapter Summary

**Anthropic Messages adapter on SDK 1.21.0: error mapping, one non-streaming call with structured-output fallback, and a tool_use loop, all against a fetch fake.**

## Performance

- **Duration:** 30 min
- **Started:** 2026-12-16T14:02:00Z
- **Completed:** 2026-12-16T14:32:00Z
- **Tasks:** 4 (preconditions plus 3 implementation tasks)
- **Files modified:** 7

## Accomplishments

- `toLlmError` maps Anthropic SDK failures onto `LlmError` in the 09-SPEC order, redacts the key, and caps detail at 4000 characters.
- `createAnthropicRunner` passes all nine `anthropic contract:` cases and the request, schema, stop-reason, and usage tests with `OpenAiFake`.
- The tool loop sends `tools` only when the catalog lists any, echoes assistant blocks unchanged, and returns only the final text.

## Task Commits

Each task was committed atomically:

1. **Task 1: Error mapping** - `dbec0c5` (feat)
2. **Task 2: createAnthropicRunner and contract suite** - `6bf673b` (feat)
3. **Task 3: Tool loop** - `59dc73e` (feat)

Task 0 was the precondition check. It matched, including SDK `1.21.0`, and has no commit.

**Plan metadata:** this summary commit (docs)

_Note: TDD tasks may have multiple commits (test → feat → refactor)_

## Files Created/Modified

- `src/adapters/llm/anthropic/errors.ts` - `KeyReadError` and `toLlmError`
- `src/adapters/llm/anthropic/errors.test.ts` - the 09-SPEC error table
- `src/adapters/llm/anthropic/anthropic-fake.ts` - `messageReply` and `anthropicErrorReply`
- `src/adapters/llm/anthropic/anthropic-runner.ts` - `createAnthropicRunner`
- `src/adapters/llm/anthropic/anthropic-runner.test.ts` - contract suite and single-request cases
- `src/adapters/llm/anthropic/anthropic-tools.test.ts` - the tool loop
- `src/adapters/llm/anthropic/index.ts` - public runner exports
- `09-SPEC.md` - 09-01 checked; 09-02 left open

## Decisions Made

- Missing `status` is expressed by deleting the class field. `LlmError` defines `status` even when the constructor omits it, so `'status' in error` would stay true.
- The 401 detail is exactly `LLM rejected api key: status code 401` plus a newline and `401 invalid x-api-key (type: authentication_error)`. The startsWith fallback was not needed.
- `requirements-completed` is empty. LLM-03 also covers provider wiring and the dry run in 09-02.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical] Omit status when the mapping row has none**

- **Found during:** Task 1
- **Issue:** `LlmError` declares `status` as a class field, so the key exists even when the constructor does not assign it. The plan's rows marked "—" require `'status' in error === false`.
- **Fix:** `Reflect.deleteProperty` when no status is passed, the same helper the cursor adapter uses. The anthropic adapter does not import that file.
- **Files modified:** `src/adapters/llm/anthropic/errors.ts`
- **Verification:** error-mapping rows 12–18 pass
- **Commit:** `dbec0c5`

**2. [Rule 3 - Blocking] Comment must not contain `openai/`**

- **Found during:** Task 2 verification
- **Issue:** The task 1 comment cited `src/adapters/llm/openai/errors.ts`. `rg openai/ src/adapters/llm/anthropic` matched that path. The plan requires no match.
- **Fix:** The comment now says "the OpenAI adapter error mapping". The edit landed in the tool-loop commit because the file had been restored to the task 1 text before the runner commit was created.
- **Files modified:** `src/adapters/llm/anthropic/errors.ts`
- **Verification:** `rg openai/` on the adapter tree has no match
- **Commit:** `59dc73e`

**Total deviations:** 2 auto-fixed (1 missing behavior, 1 verification blocker). **Impact:** the specified tests and the plan's ripgrep checks pass. No extra provider behavior was added.

### Plan boundary

`STATE.md` and `ROADMAP.md` were not advanced. `STATE.md` still points at phase 7 plan 1 (`07-02` not started). `state.advance-plan` would move that cutover plan. Phases 8–10 run beside phase 7. 09-02 was not checked. This matches the 08-01 summary.

## TDD Gate Compliance

Each implementation task was red first (`ERR_MODULE_NOT_FOUND` or failing assertions), then green. The plan's `<done>` lines name one `feat(llm)` commit per task, so there is no separate `test(09-01)` commit.

## Authentication Gates

None

## Issues Encountered

A pre-existing cursor test, `abort during a run cancels and closes the agent`, failed once with `fake.cancels` 0 !== 1. The next full `npm test` passed, 1081 tests, 0 failures. The anthropic adapter was not changed to chase it.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Ready for 09-02 (provider wiring, reference docs, credentialed dry run). This execution did not start it.
- `providers.ts` was not edited. `createLlmRunner` still throws for `provider: 'anthropic'`.
- Final checks on the committed tree: `npm run typecheck`, `npm run lint`, and `npm test` exited 0 (1081 passed). `maxRetries: 0` has one match. No `openai/` import. No `process.env` in non-test anthropic sources.

## Self-Check: PASSED

- Files listed under key-files exist on disk.
- Commits `dbec0c5`, `6bf673b`, and `59dc73e` are in `git log`.

---

*Phase: 09-anthropic-adapter*
*Completed: 2026-12-16*
