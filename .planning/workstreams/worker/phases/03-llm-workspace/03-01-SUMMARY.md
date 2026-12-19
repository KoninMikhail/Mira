---
phase: 03-llm-workspace
plan: "01"
subsystem: llm
tags: [llm, secrets, redaction, contract-test, openai]

requires:
  - phase: 02-runtime
    provides: LlmError and the worker process entrypoint from Phase 2
provides:
  - SecretSource that re-reads an env var or a file on every read()
  - redactSecrets, which replaces every non-empty secret with ***
  - runLlmContractSuite with the nine adapter scenarios and an in-process OpenAiFake
affects: [03-02, 03-03, openai-adapter]

tech-stack:
  added: []
  patterns:
    - Secret sources do not cache. NAME_FILE wins over NAME at construction time.
    - runLlmContractSuite registers node:test cases when the driver calls it.

key-files:
  created:
    - src/adapters/llm/secret.ts
    - src/adapters/llm/redact.ts
    - src/adapters/llm/contract/openai-fake.ts
    - src/adapters/llm/contract/run-contract-suite.ts
    - src/adapters/llm/contract/index.ts
  modified: []

key-decisions:
  - "A missing secret file is rethrown with the env label in the message. A raw ENOENT does not name the variable."
  - "OpenAiFake tool_calls use the OpenAI function shape so the openai adapter can read them."

patterns-established:
  - "Missing values use isPresent (value !== undefined)."
  - "src/adapters/llm imports worker ports and node built-ins. It does not import core, config, or worker runtime."

requirements-completed: [LLM-01, LLM-05]

duration: 16min
completed: 2026-12-16
---

# Phase 3 Plan 01: LLM Secrets and Contract Suite Summary

**Per-call secret sources, secret redaction, and a nine-scenario LLM contract suite backed by an in-process OpenAI fake**

## Performance

- **Duration:** 16 min
- **Started:** 2026-12-16T02:30:40Z
- **Completed:** 2026-12-16T02:46:45Z
- **Tasks:** 2 (Task 0 was a gate and was not committed)
- **Files modified:** 7 created

## Accomplishments

- `SecretSource.read()` hits the env or the file on every call, so a rotation needs no restart. `secretFromEnv` prefers `NAME_FILE` and throws at construction when neither source is set.
- `redactSecrets` replaces every non-empty secret and ignores blanks.
- `runLlmContractSuite` registers the nine scenarios (`text-ok`, `json-ok`, `usage`, `auth-401`, `rate-limit-429`, `server-500`, `deadline`, `pre-aborted`, `secret-in-error`). `OpenAiFake` records each fetch and honors abort, delay, and hang without opening a socket.

LLM-01 and LLM-05 are only started here. The openai driver that runs this suite lands in plan 03-02. DeepSeek is plan 03-03.

## Task Commits

Each committing task was committed atomically:

1. **Task 0: Preconditions** - no commit (gate)
2. **Task 1: Secret sources and redaction** - `8053dc7` (feat)
3. **Task 2: Fake OpenAI-compatible server and contract suite** - `c5ce14c` (test)

**Plan metadata:** docs commit that adds this summary

RED for Task 1 was run before the implementation. The tests failed with `ERR_MODULE_NOT_FOUND` for `secret.ts` and `redact.ts`. The plan's `<done>` lines require one commit per task, so the failing tests were not committed separately. Task 2 has no test file; the suite is exercised by the openai adapter in plan 03-02.

## Files Created/Modified

- `src/adapters/llm/secret.ts` - `envSecret`, `fileSecret`, `secretFromEnv`
- `src/adapters/llm/secret.test.ts` - rotation, empty values, file precedence
- `src/adapters/llm/redact.ts` - replace non-empty secrets with `***`
- `src/adapters/llm/redact.test.ts` - repeated, empty, and multiple secrets
- `src/adapters/llm/contract/openai-fake.ts` - fetch-compatible reply queue
- `src/adapters/llm/contract/run-contract-suite.ts` - nine `node:test` scenarios
- `src/adapters/llm/contract/index.ts` - suite, types, and fake

## Decisions Made

- A missing secret file throws `Error` whose message includes the label (`K_FILE: ...`). `readFileSync` ENOENT text does not name the env variable, and the Task 1 behavior requires that name.
- `chatReply` tool calls use `{ id, type: 'function', function: { name, arguments } }`, the shape `readToolCalls` in the legacy engine already accepts.
- A request body that is not a JSON object throws `OpenAiFake: request body must be a JSON object` instead of being stored under a false type.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Fetch types and oxlint shape**
- **Found during:** Task 2 (contract suite)
- **Issue:** `lib` is ES2023, so `RequestInfo` and `BodyInit` are not defined, and `RequestInit.signal` includes `null`. oxlint requires switch braces, `ToolCallSpec[]` for the named alias, and no braces on a single-statement `if`.
- **Fix:** Typed fetch input with `Parameters<typeof fetch>`, parsed `RequestInit['body']`, treated a signal as present only when it is an `AbortSignal`, and matched the lint shape.
- **Files modified:** `src/adapters/llm/contract/openai-fake.ts`, `src/adapters/llm/contract/run-contract-suite.ts`
- **Verification:** `npm run typecheck` and `npm run lint` exit 0
- **Committed in:** `c5ce14c`

## TDD Gate Compliance

The plan `type` is `tdd`, and each task sets `tdd="true"`. PLAN-CONVENTIONS and the plan `<done>` lines require one commit per task, with the subjects `feat(llm): ...` and `test(llm): ...`. There is no separate `test(03-01)` RED commit and no `feat(03-01)` GREEN commit. Task 1 RED was the module-not-found failure above. Task 2 ships the suite without a test file, as the plan says.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Plan 03-02 can call `runLlmContractSuite('openai', driver)` and pass `OpenAiFake.fetch` into `createOpenAiRunner`.
- The deadline scenario aborts the task signal after 100 ms and accepts `LlmError` code `aborted` or `timeout` within 2 s. `pre-aborted` requires `requestCount() === 0`.
- `secret-in-error` fails the scenario when `error.message` still contains `setup.secret`.

## Test Count

12 unit tests added (546 → 558). A throwaway driver, not committed, registered all nine contract tests and they passed. `npm run typecheck`, `npm run lint`, and `npm test` exited 0 before each committing task.

## Self-Check: PASSED

- Commits `8053dc7` and `c5ce14c` are on `main`.
- Created files listed above exist.
- Unrelated dirty files were not staged.

---
*Phase: 03-llm-workspace*
*Completed: 2026-12-16*
