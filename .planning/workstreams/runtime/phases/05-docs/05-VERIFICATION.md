---
phase: 05-docs
verified: 2026-12-18T20:52:00Z
status: passed
score: 9/9 must-haves verified
overrides_applied: 0
gaps: []
# Out of scope, not a gap: check-links.mjs still exits 1 on two links in
# docs/01-concepts/domain-glossary.md (lines 5 and 205) to
# ../03-reference/finding-fingerprint.md. 05-SPEC limits the link check to
# files this phase created or edited. This report does not claim exit 0.
---

# Phase 5: Docs, deploy, memory bank Verification Report

**Phase Goal:** an outside user can mount a harness, add a model, run a CLI worker, and write their own worker from the docs alone.
**Verified:** 2026-12-18T20:52:00Z
**Status:** passed
**Re-verification:** Yes — `profiles/` was removed from the harness write-up. Glossary links were left untouched.

## Goal Achievement

The three roadmap success criteria hold in the tree. The 05-SPEC leftover grep returns only allowed matches. Relative links in files this phase created or edited resolve. `check-links.mjs` still exits 1 on two pre-existing glossary links; that file is outside the spec's link scope.

### Observable Truths

| # | Truth | Status | Evidence |
| --- | --- | --- | --- |
| 1 | `docs/03-reference/harness.md` documents every `harness.yml` and `pack.yml` key, every placeholder, every engine's params, and every startup error. | ✓ VERIFIED | Keys match `MANIFEST_KEYS`, `PACK_KEYS`, `REVIEW_KEYS`, `REPO_RULES_KEYS`, and CLI `PARAM_KEYS`. Placeholders match `mrValues`, `renderReviewPrompt`, and `renderAssistantPrompt`. Reserved keys, CLI param errors, and every `new HarnessError` in `src/worker/harness/` and `src/adapters/harness/fs/read-harness-tree.ts` are in the Errors section. Built-in `default` and `deepseek` packs match `harness/harness.yml` and `harness/deepseek/pack.yml`. |
| 2 | `docs/02-guides/customize-harness.md` walks through mounting, a per-model pack, params, a CLI worker, and the v1 → v2 upgrade. | ✓ VERIFIED | Sections 1–6 and "Upgrading from schema v1" are on disk. Mount is a full directory replace (`MIRA_HARNESS_DIR`). `harness.loaded` fields match `src/entrypoints/worker/main.ts`. CLI section links to `examples/cli-claude-code/README.md` (link checker did not flag it). |
| 3 | `worker-contract.md` describes schema v2 and how to write a worker. | ✓ VERIFIED | Intro, both tables, and JSON examples use `schemaVersion` `2`, matching `WORKER_SCHEMA_VERSION` in `src/contracts/worker/envelope.ts`. No dual-version window. `harnessRevision` replaces `promptRevision`. No `profile` or `contextBudget` rows. "Write your own worker" is present. |
| 4 | `review-profiles.md` is gone and nothing links to it. | ✓ VERIFIED | `docs/03-reference/review-profiles.md` is absent. `review-profiles` has no match under `docs/` or `README.md`. Planning files still name the old path; they are not links to the file. |
| 5 | Architecture and operations docs describe the harness in the worker, engines, contract v2, and the new log events. | ✓ VERIFIED | `overview.md`, `worker-layer.md`, `review-pipeline.md`, `decomposition-context-budget.md`, and `triggers.md` put prompts in the worker harness and the review key at `review.v5` (`REVIEW_KEY_VERSION` in `src/entrypoints/main.ts`; CI suffix via `foldCiIntoPromptVersion`). `deployment.md` lists `WORKER_ENGINE` and `MIRA_HARNESS_DIR`, plus Custom harness, CLI workers, and the v1 upgrade link. `observability.md` rows for `harness.loaded` (`dir`, `default`, `packs`, `models`, `engine`) and `review.harness` (`command_id`, `model`, `harness_revision`) match the log calls. |
| 6 | `security.md` states that the harness is trusted operator configuration and describes the CLI clean room. | ✓ VERIFIED | "Harness trust" matches `childEnv` in `src/adapters/llm/cli/cli-runner.ts`: fresh `HOME`, `PATH`, `HOME`, `LANG=C.UTF-8`, `SYSTEMROOT` on Windows, pack `env`, `keyEnv`, no worker secrets, `cwd: scratch` vs checkout. |
| 7 | The production compose file shows how to mount a harness without changing the default behavior. | ✓ VERIFIED | `deploy/docker-compose.prod.yml` keeps `MIRA_HARNESS_DIR` and the read-only volume commented. `WORKER_LLM_BASE_URL` is `${WORKER_LLM_BASE_URL:-}`, as the plan required. |
| 8 | The memory bank describes harness packs, engines, and contract v2. | ✓ VERIFIED | `.agents/instructions/architecture.md` (Worker harness, `ENGINE_FACTORIES`, `cli`, `review.v5`, schema v2), `codebase-map.md` (`harness/`, `examples/cli-claude-code/`, `src/worker/harness/`, `src/adapters/harness/fs/`, `llm/` includes `cli`, contract v2), `tech-stack.md` (`WORKER_ENGINE`, `MIRA_HARNESS_DIR`), `project-brief.md`. `.agents/README.md` reference row mentions harness. |
| 9 | The 05-SPEC grep returns only allowed matches, and every relative link in files this phase created or edited resolves. | ✓ VERIFIED | Remaining grep lines are historical text, Removed tables (plus the Removed lead sentence in `environment.md`), and the upgrade table. Phase links in the table below are wired. `check-links.mjs` still exits 1; both hits are `domain-glossary.md`, which this phase did not create or edit. |

**Score:** 9/9 truths verified

Roadmap success criteria 1–3 are truths 1, 4, and 8. Truth 1 uses the stricter 05-01 wording (placeholders and engine params included).

### Required Artifacts

| Artifact | Expected | Status | Details |
| --- | --- | --- | --- |
| `docs/03-reference/harness.md` | Format: keys, placeholders, params, errors | ✓ VERIFIED | Compared to `manifest.ts`, `build-catalog.ts`, `check-engine.ts`, `read-harness-tree.ts`, `cli-runner.ts`, openai/anthropic `validateParams` |
| `docs/02-guides/customize-harness.md` | Mount, per-model pack, params, CLI, upgrade | ✓ VERIFIED | Sections present; example link resolves |
| `docs/03-reference/worker-contract.md` | Schema v2 and write-your-own-worker | ✓ VERIFIED | `WORKER_SCHEMA_VERSION = 2` |
| `docs/03-reference/environment.md` | `WORKER_ENGINE`, `MIRA_HARNESS_DIR`, removed-env texts | ✓ VERIFIED | Four worker `WorkerConfigError` strings match `src/config/worker.ts`. Core ignores `MIRA_PROFILES_DIR` (only reader is the worker forbid). |
| `docs/03-reference/policy-config.md` | Removed `profile` and `context_budget` | ✓ VERIFIED | Load errors match `fail()` in `src/config/policy-config.ts` |
| `docs/02-guides/configure-project-policy.md` | Same removed keys | ✓ VERIFIED | Same two budget strings plus `profile` |
| `docs/05-operations/security.md` | Harness trust and CLI clean room | ✓ VERIFIED | Matches `childEnv` |
| `docs/05-operations/deployment.md` | Engine, harness mount, CLI, upgrade link | ✓ VERIFIED | |
| `docs/05-operations/observability.md` | `harness.loaded`, `review.harness` | ✓ VERIFIED | Field names match the log payloads |
| `deploy/docker-compose.prod.yml` | Commented harness mount | ✓ VERIFIED | Default image harness stays in place until uncommented |
| `.agents/instructions/architecture.md` | Packs, engines, contract v2 | ✓ VERIFIED | |
| `docs/03-reference/review-profiles.md` | Deleted | ✓ VERIFIED | Absent |
| `.planning/workstreams/runtime/phases/05-docs/check-links.mjs` | Relative link checker | ✓ VERIFIED | Runs; exit 1 is a real miss, not a stub |

### Key Link Verification

| From | To | Via | Status | Details |
| --- | --- | --- | --- | --- |
| `customize-harness.md` | `harness.md` | relative link | WIRED | File exists |
| `customize-harness.md` | `worker-contract.md` | relative link | WIRED | Write-your-own section exists |
| `customize-harness.md` | `examples/cli-claude-code/README.md` | relative link | WIRED | Not reported by the link checker |
| `deployment.md` | `customize-harness.md#upgrading-from-schema-v1` | relative link | WIRED | Heading "Upgrading from schema v1" is present |
| `architecture.md` | `harness.md` | relative links | WIRED | |
| `security.md` | `cli-runner.ts` `childEnv` | prose | WIRED | Allowlist matches the spawn env |
| `observability.md` | `worker/main.ts`, `handle-result.ts` | event names | WIRED | |
| `domain-glossary.md` | `finding-fingerprint.md` | relative link | OUT OF SCOPE | Lines 5 and 205. Target missing. File was not created or edited in this phase. `check-links.mjs` exits 1. Not a failed must-have. |

### Data-Flow Trace (Level 4)

Documentation does not render runtime state. The format reference was traced to the constructors that produce the strings.

| Artifact | Data Variable | Source | Produces Real Data | Status |
| --- | --- | --- | --- | --- |
| `docs/03-reference/harness.md` Errors | `HarnessError` message | `manifest.ts`, `build-catalog.ts`, `read-harness-tree.ts`, `check-engine.ts` plus engine `validateParams` | Yes — one row per thrown text | ✓ FLOWING |
| `docs/03-reference/environment.md` Removed | `WorkerConfigError` message | `forbidRemovedEnv` in `src/config/worker.ts` | Yes | ✓ FLOWING |
| `docs/03-reference/policy-config.md` Removed keys | `PolicyConfigError` | `fail()` in `src/config/policy-config.ts` | Yes | ✓ FLOWING |
| `docs/05-operations/observability.md` | log fields | `harness.loaded`, `review.harness` call sites | Yes | ✓ FLOWING |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
| --- | --- | --- | --- |
| `review-profiles.md` is gone | `python` `os.path.exists` on `docs/03-reference/review-profiles.md` | `absent` | ✓ PASS |
| Relative links under `docs/`, `examples/`, `README.md`, `AGENTS.md` | `node .planning/workstreams/runtime/phases/05-docs/check-links.mjs` | exit 1; two hits in `domain-glossary.md`. Spec checks new and edited files only. The checker does not exit 0. | OUT OF SCOPE |
| `npm run typecheck`, `npm run lint`, `npm test` | re-run after the ADR wording fix | typecheck exit 0, lint exit 0 (pre-existing warnings), test 1104 pass / 0 fail / 1 skipped. Integration tests not run. | ✓ PASS |

### Probe Execution

| Probe | Command | Result | Status |
| --- | --- | --- | --- |
| `.planning/workstreams/runtime/phases/05-docs/check-links.mjs` | `node .planning/workstreams/runtime/phases/05-docs/check-links.mjs` | exit 1, `2 broken link(s)`, both in `domain-glossary.md`. Outside the spec's link scope. The checker does not exit 0. | NOTED |

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
| --- | --- | --- | --- | --- |
| DOC-02 | 05-01, 05-02 | Format reference, customize guide, contract v2, environment, policy, deployment, security, and the memory bank match the code. `review-profiles.md` is deleted. | ✓ SATISFIED | Named files exist and match the code paths above. `review-profiles.md` is deleted. The leftover grep matches only allowed history, Removed tables, and the upgrade section. |

No phase-5 requirement ID is absent from the plans. DOC-03 is phase 6.

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
| --- | --- | --- | --- | --- |
| `docs/02-guides/customize-harness.md` | 97 | "Removed settings stop the process with a message that names them." | ℹ️ Info | Core does not stop on `MIRA_PROFILES_DIR`; `environment.md` already says core ignores it. The worker does refuse the four removed names. |
| `docs/04-architecture/review-pipeline.md` | 141 | CI suffix examples are only `+ci.green` / `+ci.red` | ℹ️ Info | `foldCiIntoPromptVersion` also appends `+ci.none` and `+ci.timeout`. `environment.md` states the rule as `+ci.<kind>` for any settled outcome other than wait. |

No `TBD`, `FIXME`, or `XXX` in `docs/**/*.md`.

### Human Verification Required

None. The checks above are file and source comparisons. No UI flow.

### Gaps Summary

No failed must-haves remain. `overrides_applied` stays 0; nothing was overridden.

Roadmap criteria are met: `harness.md` matches the format in code, `review-profiles.md` is gone and `docs/` plus `README.md` do not link to it, and the memory bank describes packs, engines, and contract v2. An outside user can follow `customize-harness.md` and `worker-contract.md` for mount, a per-model pack, params, a CLI worker, and a custom worker.

The decision record was removed when the ADR log was cleared on 2026-12-19.

Remaining grep hits, all allowed:

| File | Lines | Why allowed |
| --- | --- | --- |
| `docs/02-guides/customize-harness.md` | 90–95 | Upgrade section, "Upgrading from schema v1" |
| `docs/02-guides/configure-project-policy.md` | 157–158 | Removed keys table |
| `docs/03-reference/policy-config.md` | 139–140 | Removed keys table |
| `docs/03-reference/environment.md` | 85, 89–93 | Removed section: lead sentence plus the table that names the old env keys |
| The decision record was removed when the ADR log was cleared on 2026-12-19. | 11, 30, 31, 34, 67–69 | historical text |
| The decision record was removed when the ADR log was cleared on 2026-12-19. | 26 | historical text |
| The decision record was removed when the ADR log was cleared on 2026-12-19. | 20 | historical text; 05-SPEC decision 3 leaves this text in place |

### Accepted out of scope

`node .planning/workstreams/runtime/phases/05-docs/check-links.mjs` exits 1 with `2 broken link(s)`. Both are in `docs/01-concepts/domain-glossary.md`:

- line 5 → `../03-reference/finding-fingerprint.md`
- line 205 → `../03-reference/finding-fingerprint.md`

That file was not created or edited in this phase. 05-SPEC acceptance checks relative links only in new and edited files, and 05-02 Task 3 said to leave broken links in untouched files. These two links are an accepted out-of-scope note, not a failed must-have. This report does not claim the checker exits 0.

Truth 9 is scored against that spec scope, so the score is 9/9. The earlier plan sentence that said every relative link under `docs/` resolves is wider than the spec; it is not what this re-verification marks passed.

---

_Verified: 2026-12-18T20:52:00Z_
_Verifier: gsd-executor (re-verification)_
