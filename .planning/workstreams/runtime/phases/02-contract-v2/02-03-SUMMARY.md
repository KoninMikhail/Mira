---
phase: 02-contract-v2
plan: "03"
subsystem: core
tags: [policy, prompts, profiles, review-key, deploy]

requires:
  - phase: 02-contract-v2
    provides: operator MCP edits policy only (02-02)
provides:
  - ProjectPolicy has no profile; a policy file with profile fails at load
  - Review key version is the constant review.v5 plus the CI suffix
  - prompts/ and profiles/ are untracked; core and dev images do not copy them
affects: [03-engines]

tech-stack:
  added: []
  patterns:
    - "Core does not read prompt or profile files"
    - "Stack advice lives in a worker harness pack prompt"

key-files:
  created: []
  modified:
    - src/core/policy/types.ts
    - src/core/policy/merge.ts
    - src/config/policy-config.ts
    - src/config/index.ts
    - src/adapters/operator/policy-harness.ts
    - src/core/orchestrator/pipeline.ts
    - src/core/operator/index.ts
    - src/core/dispatch/fixtures.ts
    - src/entrypoints/main.ts
    - deploy/Dockerfile
    - deploy/Dockerfile.dev
    - deploy/docker-compose.dev.yml
    - deploy/config.example.yml

key-decisions:
  - "The review key version is review.v5; a harness edit does not change it"
  - "profile fails at load with the message; the path prefix stays config.defaults"
  - "The worker image still copies harness/"

patterns-established:
  - "createHarnessEditor takes only the live policy source"

requirements-completed: [CON-02, CON-04, HAR-07]

duration: 12min
completed: 2026-12-18
---

# Phase 2 Plan 03: Core without profiles Summary

**Core no longer reads stack profiles or prompt files. The review key is `review.v5` plus the CI suffix, and `prompts/` and `profiles/` are gone from the images and from git.**

## Performance

- **Duration:** 12 min
- **Started:** 2026-12-18T14:56:00Z
- **Completed:** 2026-12-18T15:08:22Z
- **Tasks:** 2 (Task 0 was a gate, no commit)
- **Files modified:** 29

## Accomplishments

- `ProjectPolicy` has no `profile`. YAML `defaults.profile: node` throws `PolicyConfigError` with message `config.defaults.profile: removed; stack advice now lives in a worker harness pack prompt`.
- The review key uses `REVIEW_KEY_VERSION` (`review.v5`) and `foldCiIntoPromptVersion`. `resolveGuidanceVersion` is gone.
- `src/config/profiles.ts`, `src/config/profiles.test.ts`, and `src/core/operator/fingerprint.ts` are deleted. `src/core/operator/index.ts` no longer exports `harnessFingerprint`.
- `createHarnessEditor(livePolicy)` no longer reloads profiles on `writePolicy`.
- Core and dev images do not copy `prompts` or `profiles`. The worker stage still copies `harness/`. Compose no longer mounts those directories or sets `MIRA_PROFILES_DIR`. `WORKER_OPENAI_PROFILE` stays.
- `git ls-files prompts profiles` is empty. An ignored `prompts/debug.log` is still on disk. `profiles/` is not.

## Task Commits

1. **Task 1: Core without profiles and prompt fingerprints** - `78eefc2` (feat)
2. **Task 2: Images, compose, example config, and deleted directories** - `2d48642` (build)

**Plan metadata:** docs commit that adds this summary

## Files Created/Modified

- `src/core/policy/types.ts` - deleted `profile`
- `src/core/policy/merge.ts` - merge returns the object literal with no profile
- `src/core/policy/policy.test.ts` - profile load fails with the message
- `src/config/policy-config.ts` - `profile` fails in `parsePartialProjectPolicy`
- `src/config/index.ts` - dropped the profiles exports
- `src/config/profiles.ts`, `src/config/profiles.test.ts` - deleted
- `src/adapters/operator/policy-harness.ts` - `serializeProject` no longer writes `profile`
- `src/core/orchestrator/pipeline.ts` - review key uses `deps.promptVersion` only
- `src/core/operator/fingerprint.ts` - deleted; export removed from `index.ts`
- `src/core/dispatch/fixtures.ts` - sample review key prompt version is `review.v5`
- `src/entrypoints/main.ts` - `REVIEW_KEY_VERSION`, no profile loader
- `deploy/Dockerfile`, `deploy/Dockerfile.dev` - no prompts or profiles copy; harness copy stays on the worker
- `deploy/docker-compose.dev.yml` - dropped the mounts and `MIRA_PROFILES_DIR`
- `deploy/config.example.yml` - no `profile` keys or comments
- `prompts/`, `profiles/` - removed from git

## Tests added

- `parsePolicyConfig rejects a stack profile` asserts the full `PolicyConfigError` message.
- Deleted the profile inherit/override test, the non-string profile test, the guidance-version pipeline test, the stack-profile snapshot test, and `src/config/profiles.test.ts`.
- Dispatch command ids that used the old sample key now expect `review.v5`.

Suite: 1061 tests, 1060 pass, 1 skipped (was 1070 before this plan). `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` exited 0 before each task commit.

## Decisions Made

- The thrown path is `config.defaults.profile`, the same prefix `fail()` already uses for `context_budget`. The message body is the 02-SPEC text.
- The sample harness revision in the result handler test is `default@12345678`, matching the other fixture in that file, so `review.v4` is gone from `src`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Dispatch tests still expected the old review key**

- **Found during:** Task 1
- **Issue:** `src/core/dispatch/build-command.test.ts` is not in `files_modified`, but step 9 says to fix tests that compare `review.v4+review.v4@12345678`. After `profile` left `ProjectPolicy`, the snapshot test also failed typecheck.
- **Fix:** Expected command ids use `review.v5`. Deleted the stack-profile snapshot test. The sample `commandId` uses `review.v5` so `review.v4` does not remain in that file.
- **Files modified:** `src/core/dispatch/build-command.test.ts`, `src/core/dispatch/fixtures.ts`
- **Commit:** `78eefc2`

**2. [Rule 3 - Blocking] One harness revision fixture still said review.v4**

- **Found during:** Task 1
- **Issue:** The plan grep for `review.v4` under `src` still hit `src/core/orchestrator/handle-result.test.ts`. That string is a sample `harnessRevision`, not the review key, and nothing asserts the old text.
- **Fix:** Changed the sample to `default@12345678`.
- **Files modified:** `src/core/orchestrator/handle-result.test.ts`
- **Commit:** `78eefc2`

**3. [Plan wording] Error path includes the config prefix**

- **Found during:** Task 1
- **Issue:** The plan's test sentence says the message is `defaults.profile: removed; ...`. `parsePolicyRoot` passes `config.defaults` into `fail()`, which is how `context_budget` already reports.
- **Fix:** The test expects `config.defaults.profile: removed; stack advice now lives in a worker harness pack prompt`. The message body matches 02-SPEC.
- **Files modified:** `src/core/policy/policy.test.ts`
- **Commit:** `78eefc2`

## Verification notes

- Task 0 passed: no `read_harness` under `src`, one `PROMPT_VERSION = 'review.v4'` in `main.ts`, `resolveGuidanceVersion` in both pipeline and main, eight tracked files under `prompts` and `profiles`, and typecheck, lint, and test exited 0 (1070 tests).
- `graphify-out/graph.json` was present. Queried it before editing. Did not run `graphify update`. Did not commit `graphify-out/` or `.agents/`. `AGENTS.md` and `docs/_ai/` were not rewritten.
- `deploy/config.example.yml` parses with `parsePolicyConfig` (`ok`).
- `git ls-files prompts profiles` is empty. `Test-Path profiles` is false. `Test-Path prompts` is true only because ignored `prompts/debug.log` remains.
- The decision record was removed when the ADR log was cleared on 2026-12-19.
- `c96eb4c`, `44ff655`, `16d4cb0`, and `72e140d` (docs agents, landed during this run) were not reverted.
- `.planning/workstreams/core/config.json` is still untracked.
- The plan grep `profile` under `src/core` and `src/contracts` still matches the new rejection test and `src/contracts/worker/codec.test.ts` (`decodeCommand drops policy.profile and policy.contextBudget`). That codec test is from 02-01 and was left in place: a stray `profile` is an unknown key and is dropped. The rejection test has to name the key.
- The plan grep `'prompts'|'profiles'` under `src` still matches the removed-env tests in `src/config/worker.test.ts`. 02-SPEC requires those tests.
- The plan grep `prompts/|profiles/` also matches harness pack paths (`prompts/review.md`, `prompts/assistant.md`). Those files are the worker harness. They were not edited.
- The 02-SPEC env-name grep also hits `profile_guidance` absence assertions in `builtin-harness.test.ts` and `render-template.test.ts`. Those predate this plan.
- `read_harness|write_harness|HarnessKind` has no match under `src`. `readHarnessTree` was not renamed.

## Follow-ups for 03-01

- Task 0 check 1 should pass: `WORKER_SCHEMA_VERSION = 2` and `git ls-files prompts profiles` is empty. Do not treat a leftover `prompts/debug.log` as a tracked file.
- `PACK_KEYS` is still `'extends', 'review', 'repoRules'`. This plan did not add `engines` or `params`.
- `WORKER_OPENAI_PROFILE` is still in `deploy/docker-compose.dev.yml`. Phase 3 owns that name.
- The worker image still copies `harness/`. Do not remove it.
- Core review key is `review.v5`. Do not point core at prompt files again.
- Phase 2 roadmap success criterion `rg profile` under `src/core` and `src/contracts` is not empty. The remaining hits are the load-error test and the codec unknown-key test. 03-01's Task 0 does not use that grep.

## Self-Check: PASSED

- Task commits on `main`: `78eefc2`, `2d48642`.
- `src/config/profiles.ts` and `src/core/operator/fingerprint.ts` are deleted.
- `REVIEW_KEY_VERSION` is `review.v5`. `createHarnessEditor` takes `livePolicy` only.
- `.planning/workstreams/core/config.json` is still untracked.
