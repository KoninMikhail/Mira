---
phase: 03-llm-workspace
plan: "02"
subsystem: llm
tags: [llm, openai, sdk, tools, json-mode, contract-test]

requires:
  - phase: 03-llm-workspace
    provides: runLlmContractSuite, OpenAiFake, redactSecrets, and SecretSource from plan 03-01
provides:
  - createOpenAiRunner on the openai SDK with the generic profile
  - toLlmError mapping SDK failures onto LlmError with redaction and a 4000-character detail cap
  - JSON-mode fallback, the 8-round tool loop, and the shared contract suite for openai
affects: [03-03, openai-adapter, deepseek]

tech-stack:
  added: []
  patterns:
    - The OpenAI client is created once per runner with maxRetries 0 and an async apiKey that reads SecretSource on every request.
    - A 400 whose message contains response_format is resent once without response_format, and JSON mode stays off for the rest of the run.
    - SDK version comes from the public openai/version export.

key-files:
  created:
    - src/adapters/llm/openai/openai-runner.ts
    - src/adapters/llm/openai/openai-runner.test.ts
    - src/adapters/llm/openai/errors.ts
    - src/adapters/llm/openai/errors.test.ts
    - src/adapters/llm/openai/index.ts
  modified: []

key-decisions:
  - "runner.version is openai/version VERSION. createRequire of openai/package.json throws ERR_PACKAGE_PATH_NOT_EXPORTED on Node 26."
  - "DeepSeek request extras stay empty in the profile switch. Plan 03-03 fills them."

patterns-established:
  - "Missing values use isPresent (value !== undefined)."
  - "src/adapters/llm/openai imports contracts, worker ports, and sibling llm modules. It does not import core, config, entrypoints, or worker runtime."

requirements-completed: [LLM-01, LLM-05]

duration: 17min
completed: 2026-12-16
---

# Phase 3 Plan 02: OpenAI Generic Runner Summary

**Generic OpenAI SDK runner with contract-suite parity, JSON-mode fallback, and the legacy 8-round tool loop**

## Performance

- **Duration:** 17 min
- **Started:** 2026-12-16T02:48:00Z
- **Completed:** 2026-12-16T03:05:00Z
- **Tasks:** 2 (Task 0 was a gate and was not committed)
- **Files modified:** 5 created

## Accomplishments

- `toLlmError` maps abort, timeout, connection, and HTTP status onto `LlmError`. Auth is 401/403, model is 404 or a 4xx that matches the legacy `MODEL_ERROR` regex, and every detail is redacted and capped at 4000 characters.
- `createOpenAiRunner` builds one OpenAI client with `maxRetries: 0` and an async `apiKey` that calls `SecretSource.read()` on every request. The generic profile passes `runLlmContractSuite`.
- JSON mode sends `response_format: { type: 'json_object' }` and retries once without it when a 400 mentions `response_format`. The tool loop matches legacy `#converse`: 8 rounds, 32 KiB tool results, the same error texts, refusal, empty choices, and summed usage.

LLM-01 and LLM-05 are not finished by this plan alone. The deepseek profile is plan 03-03. Provider wiring is plan 03-05.

## Task Commits

Each committing task was committed atomically:

1. **Task 0: Preconditions** - no commit (gate)
2. **Task 1: Error mapping** and **Task 2: createOpenAiRunner** - `dcc994e` (feat)

**Plan metadata:** docs commit that adds this summary

The plan's Task 1 `<done>` says to commit with Task 2, under `feat(llm): add openai SDK adapter with contract tests`. RED was run first: both test files failed with `ERR_MODULE_NOT_FOUND` for `errors.ts` and `index.ts`. The failing tests were not committed separately.

## Files Created/Modified

- `src/adapters/llm/openai/errors.ts` - `toLlmError`
- `src/adapters/llm/openai/errors.test.ts` - status table, abort precedence, redaction, 4000-character cap
- `src/adapters/llm/openai/openai-runner.ts` - `createOpenAiRunner`, tool loop, JSON fallback
- `src/adapters/llm/openai/openai-runner.test.ts` - contract suite plus request, tool, and usage cases
- `src/adapters/llm/openai/index.ts` - `createOpenAiRunner`, `OpenAiRunnerOptions`, `OpenAiProfile`, `MAX_TOOL_ROUNDS`, `TOOL_RESULT_MAX`

## Decisions Made

- SDK package version is `VERSION` from `openai/version` (`7.74.1`). `createRequire(import.meta.url)('openai/package.json')` throws `ERR_PACKAGE_PATH_NOT_EXPORTED` because `package.json` is not in the package exports map on Node 26.
- `profileExtras('deepseek')` returns `{}`. The switch is in place so plan 03-03 can add `thinking`, `reasoning_effort`, and `max_tokens` without restructuring the request body.
- A signal that is already aborted throws `LlmError('aborted', 'request aborted before start')` and does not call the SDK. An abort during the request uses the message `LLM request aborted`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] openai/package.json is not exported**
- **Found during:** Task 2 (createOpenAiRunner)
- **Issue:** The plan reads the SDK version with `createRequire(import.meta.url)('openai/package.json').version`. Node 26 rejects that subpath (`ERR_PACKAGE_PATH_NOT_EXPORTED`).
- **Fix:** `import { VERSION } from 'openai/version'`. That export is the installed package version (`7.74.1`).
- **Files modified:** `src/adapters/llm/openai/openai-runner.ts`
- **Verification:** `runner.version === '7.74.1'` in the identity test; `npm test` exit 0
- **Committed in:** `dcc994e`

---

**Total deviations:** 1 auto-fixed (1 blocking)
**Impact on plan:** The version string is still the installed SDK version. No request behavior changed.

## TDD Gate Compliance

The plan `type` is `tdd`, and both tasks set `tdd="true"`. Task 1 `<done>` requires one commit together with Task 2, subject `feat(llm): add openai SDK adapter with contract tests`. There is no separate `test(03-02)` RED commit. RED failed because the modules did not exist yet. GREEN is `dcc994e`.

## Issues Encountered

`npm run typecheck` failed once because `src/adapters/workspace/git/git-workspace.test.ts` was mid-edit on the parallel executor (`Cannot find module './index.ts'`). A rerun exited 0. Those files were not changed here.

After `dcc994e`, a later `npm test` failed in `src/adapters/workspace/git/git-workspace.real.test.ts` (`mirror checkout against a local bare repository`, ENOENT on `a.txt`). A rerun failed the same way. That file is owned by the workspace executor and was not edited here. The openai suite was green at `dcc994e` (626 passing).

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Plan 03-03 can fill the `deepseek` arm of `profileExtras` and add the model allow-list and `finish_reason === 'length'` check.
- `createOpenAiRunner`, `OpenAiRunnerOptions`, `OpenAiProfile`, `MAX_TOOL_ROUNDS`, and `TOOL_RESULT_MAX` are exported from `src/adapters/llm/openai/index.ts`.
- `rg -n "maxRetries: 0" src/adapters/llm/openai` matches once, in `openai-runner.ts`.

## Test Count

42 tests added in `errors.test.ts` and `openai-runner.test.ts` (15 error-mapping cases, 9 contract scenarios, 18 runner cases). At commit time `npm test` reported 626 passing; the workspace executor was also committing tests in the same window, so the suite delta is not only this plan. `npm run typecheck`, `npm run lint`, and `npm test` exited 0 before the commit.

## Task 0

All five checks matched:

1. `export function runLlmContractSuite` — one match in `src/adapters/llm/contract/run-contract-suite.ts`.
2. Installed `openai` version `7.74.1`.
3. `export type ApiKeySetter = () => Promise<string>` — one match in `node_modules/openai/client.d.ts`.
4. `const MAX_TOOL_ROUNDS = 8` — one match in `src/adapters/engine/http/openai-chat-engine.ts`.
5. `npm run typecheck`, `npm run lint`, and `npm test` exited 0 (567 tests) before any edit.

## Self-Check: PASSED

- Commit `dcc994e` is on `main`.
- Created files listed above exist.
- Unrelated dirty files were not staged. `STATE.md`, `ROADMAP.md`, and `03-SPEC.md` were not edited.

---
*Phase: 03-llm-workspace*
*Completed: 2026-12-16*
