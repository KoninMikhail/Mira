---
phase: 03-llm-workspace
plan: "03"
subsystem: llm
tags: [llm, openai, deepseek, dry-run]

requires:
  - phase: 03-llm-workspace
    provides: createOpenAiRunner generic profile from plan 03-02
provides:
  - deepseek profile on the openai adapter: model allow-list, thinking body, truncated finish_reason
affects: [03-05, deepseek]

tech-stack:
  added: []
  patterns:
    - The deepseek profile rejects an unknown model id before any request.
    - finish_reason length is a permanent truncated LlmError.

key-files:
  created:
    - src/adapters/llm/openai/deepseek.test.ts
  modified:
    - src/adapters/llm/openai/openai-runner.ts
    - src/adapters/llm/openai/index.ts

key-decisions:
  - "Credentialed dry-run used profile generic against the DeepSeek OpenAI-compatible root, with the key only in .env.deepseek.local."

patterns-established:
  - "Provider keys stay in gitignored .env.*.local files and are not committed."

requirements-completed: [LLM-01, LLM-05]

duration: 15min
completed: 2026-12-16
---

# Phase 3 Plan 03: DeepSeek profile Summary

**The openai adapter sends the DeepSeek thinking request and rejects unknown model ids before the call.**

## Performance

- **Duration:** 15 min
- **Started:** 2026-12-16
- **Completed:** 2026-12-16
- **Tasks:** 3
- **Files modified:** 3

## Accomplishments

- Profile `deepseek` sends `thinking`, `reasoning_effort: 'high'`, `max_tokens: 65536`, and `stream: false`.
- An id outside `deepseek-flash` and `deepseek-v4-pro` fails before the request.
- `finish_reason === 'length'` becomes `LlmError` `truncated`.
- A credentialed generic dry-run against DeepSeek returned the text `pong`.

## Task Commits

1. **Task 1: deepseek profile** - `a90aab9` (feat)
2. **Task 2: credentialed dry-run** - no commit (the script stayed in the OS temp dir)

**Plan metadata:** this summary commit.

## Files Created/Modified

- `src/adapters/llm/openai/openai-runner.ts` - deepseek profile branch
- `src/adapters/llm/openai/index.ts` - exports `DEEPSEEK_MODELS` and `DEEPSEEK_MAX_TOKENS`
- `src/adapters/llm/openai/deepseek.test.ts` - profile behavior

## Dry-run

Command: `node --env-file=.env.deepseek.local` against `createOpenAiRunner` with `profile: 'generic'`.

Result, with the key removed: `text` was `pong`. Usage was `inputTokens` 38, `outputTokens` 14, `totalTokens` 52, `cacheReadTokens` 0, `reasoningTokens` 11.

## Deviations

None in the committed adapter. The dry-run read `.env.deepseek.local` instead of `.env`, because `.env` has only GitLab variables.

## TDD Gate Compliance

Task 1 is the feat commit `a90aab9`. The human dry-run is not a RED/GREEN code task.

## User Setup Required

`.env.deepseek.local` holds `LLM_BASE_URL`, `LLM_API_KEY`, and `LLM_MODEL` for this checkpoint. It is gitignored.

## Next Phase Readiness

Plan 03-05 can wire `loadWorkerConfig` and the openai runner into the worker process.

## Test Count

The suite was 644 passing before the dry-run. The dry-run added no unit test.

## Self-Check: PASSED

- Commit `a90aab9` is on `main`.
- `src/adapters/llm/openai/deepseek.test.ts` exists.
- The dry-run response contained `pong` and did not include the API key.

---
*Phase: 03-llm-workspace*
*Completed: 2026-12-16*
