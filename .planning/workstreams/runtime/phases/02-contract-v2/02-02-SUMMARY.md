---
phase: 02-contract-v2
plan: "02"
subsystem: operator
tags: [operator, mcp, policy, harness]

requires:
  - phase: 02-contract-v2
    provides: worker schema v2 and harnessRevision on results (02-01)
provides:
  - Operator MCP registers no read_harness or write_harness tool
  - PolicyHarnessEditor has only readPolicy and writePolicy
  - FilePolicyHarnessEditor takes only policyPath
affects: [02-03]

tech-stack:
  added: []
  patterns:
    - "Operator MCP edits the policy file only"
    - "Prompt and profile files are not an operator port"

key-files:
  created: []
  modified:
    - src/core/operator/editor.ts
    - src/core/operator/index.ts
    - src/adapters/operator/mcp/deps.ts
    - src/adapters/operator/mcp/server.ts
    - src/adapters/operator/mcp/server.test.ts
    - src/adapters/operator/policy-harness.ts
    - src/adapters/operator/policy-harness.test.ts
    - src/entrypoints/api/operator-mcp.test.ts
    - src/entrypoints/main.ts

key-decisions:
  - "read_harness and write_harness are removed; policy tools stay"
  - "Class names PolicyHarnessEditor and FilePolicyHarnessEditor stay"
  - "harnessFingerprint stays exported until 02-03"

patterns-established:
  - "FilePolicyHarnessEditor is constructed with policyPath only"

requirements-completed: [CON-05]

duration: 6min
completed: 2026-12-18
---

# Phase 2 Plan 02: Operator MCP Summary

**Operator MCP no longer edits prompts or profiles. The server keeps the policy tools, and the file editor takes only a policy path.**

## Performance

- **Duration:** 6 min
- **Started:** 2026-12-18T14:49:00Z
- **Completed:** 2026-12-18T14:55:08Z
- **Tasks:** 2 (Task 0 was a gate, no commit)
- **Files modified:** 9

## Accomplishments

- The operator MCP tool list, sorted, is `get_review`, `list_findings`, `list_ignores`, `list_reviews`, `read_policy`, `secrets_status`, `write_policy`.
- `PolicyHarnessEditor` and the adapter port have only `readPolicy` and `writePolicy`.
- `FilePolicyHarnessEditor` takes `{ policyPath }`. A blank path throws `OperatorHarnessError` with message `policyPath is required`.
- `createHarnessEditor` is still `(livePolicy, reloadProfiles)`. It no longer passes `rootDir` or `profilesDir`, and the returned object has no harness methods. `writePolicy` still calls `reloadProfiles`.
- `serializeProject` still writes `profile`. `harnessFingerprint` is still exported from `src/core/operator/index.ts`.

## Task Commits

1. **Task 1: Operator MCP without harness editing** - `93b50e3` (feat)

**Plan metadata:** docs commit that adds this summary

## Files Created/Modified

- `src/core/operator/editor.ts` - deleted `HarnessKind`, `readHarness`, `writeHarness`
- `src/core/operator/index.ts` - port export is `PolicyHarnessEditor` only; `harnessFingerprint` stays
- `src/adapters/operator/mcp/deps.ts` - deleted `HarnessKind`, `HarnessDocument`, `HarnessWrite`, and the harness methods
- `src/adapters/operator/mcp/server.ts` - deleted `read_harness`, `write_harness`, and their helpers
- `src/adapters/operator/policy-harness.ts` - file editor is policy-only; `profile` serialization stays
- `src/entrypoints/main.ts` - `createHarnessEditor` builds the editor with `policyPath` only
- Tests updated to the policy-only editor and the seven tool names

## Tests added

- `a blank policyPath is rejected` asserts `OperatorHarnessError` and the message `policyPath is required`.
- Removed the prompt, profile-name, and `read_harness` / `write_harness` tests, and the adapter-local `harnessFingerprint` test.
- The existing `registers only the operator tools` test now expects the seven policy and status names.

Suite: 1070 tests, 1069 pass, 1 skipped. `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` exited 0 before the feature commit.

## Deviations from Plan

### Auto-fixed Issues

**1. [Plan wording] The constructor test to replace was not in the file**

- **Found during:** Task 1
- **Issue:** The plan said to replace a test named "policyPath and rootDir are required". That test did not exist. The old message lived only in the constructor.
- **Fix:** Added `a blank policyPath is rejected`, which constructs `new FilePolicyHarnessEditor({ policyPath: ' ' })` and expects `OperatorHarnessError` with message `policyPath is required`.
- **Files modified:** `src/adapters/operator/policy-harness.test.ts`
- **Commit:** `93b50e3`

**2. [Verification] Dropped the adapter-local fingerprint test**

- **Found during:** Task 1
- **Issue:** Plan verification requires no `harnessFingerprint` match under `src/adapters/operator`. The unit test of that function lived in `policy-harness.test.ts`.
- **Fix:** Deleted that test and its import. The export in `src/core/operator/index.ts` stays for 02-03.
- **Files modified:** `src/adapters/operator/policy-harness.test.ts`
- **Commit:** `93b50e3`

## Verification notes

- `graphify-out/graph.json` is missing, so graphify was skipped.
- `rg` for `profileVersionTag|harnessFingerprint|profilesDir|review.v1.md|assistant.v1.md` under `src/adapters/operator` has no match.
- `read_harness`, `write_harness`, and `HarnessKind` have no match under `src`.
- A search for the substring `readHarness` still hits `readHarnessTree` in `src/adapters/harness/fs/`. That is the worker harness reader. It was not renamed.
- `ProjectPolicy.profile` and the `serializeProject` profile write were not removed.
- `c96eb4c` (`test(llm): wait for the cursor send before aborting`) was not reverted. `cursor-runner.test.ts` was not edited.
- Task 0 on this pass: `harnessRevision` one match, harness tool names two matches, `createHarnessEditor(livePolicy, reloadProfiles)`, and `npm test` exit 0 (1072 pass before the edit).

## Follow-ups for 02-03

- Remove `ProjectPolicy.profile` and the `profile` line in `serializeProject`.
- Remove the `harnessFingerprint` export and the `guidanceVersion` read of `prompts/review.v1.md`.
- `createHarnessEditor` still takes `reloadProfiles` and calls it from `writePolicy`. 02-03 removes that.
- `main.ts` still loads profiles from `MIRA_PROFILES_DIR`. Prompts and profiles directories, image copies, and the review key (`review.v5`) are 02-03.
- Do not rename `readHarnessTree`. Class renames of `PolicyHarnessEditor` stay in Future.

## Self-Check: PASSED

- Task commit on `main`: `93b50e3`.
- `createHarnessEditor` parameters are `livePolicy: LivePolicySource` and `reloadProfiles: () => void`.
- `.planning/workstreams/core/config.json` is still untracked.
