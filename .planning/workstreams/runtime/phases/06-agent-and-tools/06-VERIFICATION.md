---
phase: 06-agent-and-tools
verified: 2026-12-18T21:49:43Z
status: passed
score: 15/15 must-haves verified
overrides_applied: 0
re_verification: false
---

# Phase 6: Agent review mode and MCP servers in packs — Verification Report

**Phase Goal:** a pack uses what its engine can do: agent engines review the whole MR from the checkout in one call; HTTP engines get MCP tools declared in the pack. Breaking: `MIRA_MCP_CONFIG` is removed.
**Verified:** 2026-12-18T21:49:43Z
**Status:** passed
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths

Roadmap success criteria are the contract. Plan must-haves that only restate a success criterion are folded into that row. Plan must-haves that add a check stay as their own rows.

| # | Truth | Status | Evidence |
| --- | --- | --- | --- |
| 1 | A pack with `review.mode: agent` on a `cli` worker makes one model call per MR, without the diff in the prompt. | ✓ VERIFIED | `handle-review.ts` sets `withDiff: !agent`, partitions with `WHOLE_MR` (`Number.MAX_SAFE_INTEGER`), and loads `prompts/review-agent.md`. The cli runner declares `workspace: true`. Test `agent mode reviews the whole MR in one call without the diff` asserts one task, both fixture paths, the fixture base SHA, no `# Unified diff`, and `workspaceDir`. Test `agent mode stays one call when the chunk budget is tiny` uses `maxChunkTokens: 1` against a two-file diff. The built-in agent prompt is `review.md` with only the diff-available line replaced by the spec line that includes `{{mr.base_sha}}` and `{{mr.sha}}`. |
| 2 | The same pack on an `openai` worker stops startup with the workspace-capability error. | ✓ VERIFIED | `capabilityProblem` returns `review.mode agent needs an engine with workspace access; engine "<engine>" has none`. `HarnessError` prefixes `harness: `. `main.ts` calls `assertHarnessFitsEngine(harness, llm)` before the loop. The openai runner's capabilities are `{ workspace: false, jsonSchema: false, tools: true }`. Test `agent mode requires an engine with workspace access` asserts the exact message for engine `openai`. A pack limited to `engines: ['cli']` is skipped, which matches the spec (only packs that support the engine). |
| 3 | A pack with `mcp:` gives its commands the servers' tools on an `openai` worker; on a `cli` worker it stops startup and points to `home/`. | ✓ VERIFIED | `capabilityProblem` returns the `home/` message when `mcp.length > 0` and `!capabilities.tools`. The cli runner has `tools: false`; openai has `tools: true`. `openPackTools` connects only routed packs that support the engine and have servers, then `executeCommand` receives `tools: packTools.byPack`. `contextFor` sets `tools: deps.tools?.get(harness.name)`. Tests: capability throw for an engine without tools; `openPackTools connects only packs that have mcp`; `a command receives the tool catalog of its own pack` (other model sees `undefined`). |
| 4 | `MIRA_MCP_CONFIG` stops the worker with a removal message. | ✓ VERIFIED | `forbidRemovedEnv` throws `MIRA_MCP_CONFIG was removed; declare MCP servers in a harness pack (docs/03-reference/harness.md)`. `mcpConfigPath` is gone. Test `loadWorkerConfig rejects MIRA_MCP_CONFIG` asserts that text. `src/adapters/tools/mcp/mcp-config.ts` is absent. Under `src/`, the name appears only in `src/config/worker.ts` and `src/config/worker.test.ts`. |
| 5 | The Claude Code example runs in agent mode. | ✓ VERIFIED | `examples/cli-claude-code/harness/claude-code/pack.yml` sets `review.mode: agent` and `extends: default`. The example's `default` agent files are byte-identical to `harness/default/` (prompt 10209 bytes, system 285 bytes). `example-harness.test.ts` loads that tree, asserts `review.mode === 'agent'`, and `assertHarnessFitsEngine` against a real `createCliRunner` does not throw. |
| 6 | `pack.yml` accepts `review.mode` `chunked` or `agent` with the exact error. | ✓ VERIFIED | `parseMode` returns only those two strings and otherwise throws `review.mode must be chunked or agent`. `DEFAULT_REVIEW_SETTINGS.mode` is `chunked`. `manifest.test.ts` covers both accepted values and the rejected cases `auto` and `1`. |
| 7 | A pack in agent mode without both agent files fails the build with the exact error. | ✓ VERIFIED | `assertAgentFiles` throws `review.mode agent needs system/review-agent.md and prompts/review-agent.md`. `OPTIONAL_HARNESS_FILES` is both paths. `build-catalog.test.ts` asserts that message when only `system/review-agent.md` is present. An empty optional file throws `<file> is empty`. The built-in default pack ships both files and stays `chunked` (`builtin-harness.test.ts`). |
| 8 | Changing `review.mode` or an agent file changes the pack revision. | ✓ VERIFIED | `packRevision` appends `content.review.mode` and hashes `optionalFiles` for both agent paths (`null` when absent). `revision.test.ts` asserts a different hash for mode `agent` vs `chunked` and for adding `prompts/review-agent.md`. |
| 9 | Chunked mode behaves exactly as before. | ✓ VERIFIED | When `review.mode !== 'agent'`, the handler still uses the pack's `maxChunkTokens` and `estimate`, `prompts/review.md`, the tools/no-tools system file, and appends `# Unified diff`. Pre-existing handler tests in the same file passed in this run (one unit, retry, tools gating, workspace dir, home, params). |
| 10 | `pack.yml` accepts `mcp` with the exact errors; the nearest pack that sets `mcp` wins. | ✓ VERIFIED | `parseMcpServers` throws every row of the 06-SPEC table (`mcp.test.ts`, 18 cases, all passed). `resolvePack` uses `chain.find((pack) => pack.config.mcp !== undefined)`. `build-catalog.test.ts` asserts the parent list is inherited, `mcp: []` clears it, and a chain with no `mcp` is `[]`. |
| 11 | `${MIRA_MCP_*}` references in env and headers are resolved at startup; other references are rejected at load. | ✓ VERIFIED | `checkRefs` rejects a `${...}` whose name fails `^MIRA_MCP_[A-Z0-9_]+$` at parse time, including a lower-case header reference. `resolveMcpRefs` replaces remaining references only when connecting. `openPackTools` calls `secretFromEnv(name, env).read()`, which reads `NAME` or `NAME_FILE` and throws `<name> or <name>_FILE is required`. A lookup failure is wrapped as `pack "<pack>": mcp server "<server>": <message>`. `resolve-refs.test.ts` and `pack-tools.test.ts` cover this. `openPackTools` runs before `scrubProcessEnv`. |
| 12 | The revision hashes the unresolved `mcp` list. | ✓ VERIFIED | `packRevision` hashes `mcp: content.mcp` after parse and before `resolveMcpRefs`. `revision.test.ts` shows a different hash when a stdio server is added. The parser keeps `${MIRA_MCP_*}` as text. |
| 13 | One worker, packs checked against engine capabilities; agent mode; MCP in packs. | ✓ VERIFIED | The decision record was removed when the ADR log was cleared on 2026-12-19. |
| 14 | `harness.md` documents `review.mode`, the agent files, `{{mr.base_sha}}`, `mcp`, references, and every new error. | ✓ VERIFIED | `docs/03-reference/harness.md` has the `review.mode` row, both agent file rows, placeholder `mr.base_sha` (the page's `{{name}}` convention), the MCP section (example, fields, nearest-wins, `${MIRA_MCP_<NAME>}`, unresolved hash, HTTP engines only), and error rows whose texts match `parseMode`, `assertAgentFiles`, `capabilityProblem`, `parseMcpServers`, and the pack-tools lookup wrap. The guide, environment, security, observability, and memory bank (`architecture.md`, `codebase-map.md`, `tech-stack.md`) describe the same behavior. `docs/03-reference/mcp-config.md` is deleted and is not listed in `docs/03-reference/README.md`. |
| 15 | Nothing in `docs/` or `src/` points to `MIRA_MCP_CONFIG` or `mcp-config.md`, except the upgrade table and ADR history. | ✓ VERIFIED | `docs/` matches are only the removed-env row in `harness.md` and the upgrade row in `customize-harness.md`. The decision record was removed when the ADR log was cleared on 2026-12-19. `src/` matches are only the removal check and its test. `.env.example` and `.agents/` do not name `MIRA_MCP_CONFIG`. |

**Score:** 15/15 truths verified

### Required Artifacts

| Artifact | Expected | Status | Details |
| -------- | -------- | ------ | ------- |
| `src/worker/ports/harness.ts` | `ReviewMode`, optional agent files, `McpServerSpec`, `HarnessPack.mcp` | ✓ VERIFIED | Types match 06-SPEC. Wired through manifest, revision, catalog, and MCP parse. |
| `src/worker/harness/mcp.ts` | `parseMcpServers` with spec errors | ✓ VERIFIED | Substantive parser; 18 tests passed. |
| `src/worker/harness/check-engine.ts` | Workspace and tools capability checks | ✓ VERIFIED | Called from `main.ts` with the live runner. |
| `src/worker/handlers/review/handle-review.ts` | One agent call, no diff block | ✓ VERIFIED | See truth 1. Chunked branch retained. |
| `src/worker/shared/render-template.ts` | `mr.base_sha` | ✓ VERIFIED | `PromptMrView.baseSha` and `mrValues['mr.base_sha']`. `partition.ts` copies `baseSha`. |
| `src/entrypoints/worker/pack-tools.ts` | Open routed pack servers once | ✓ VERIFIED | Used by `main.ts`; close after `llm.close`. |
| `src/adapters/tools/mcp/resolve-refs.ts` | Resolve refs without mutating input | ✓ VERIFIED | New object; input unchanged in the test. |
| `src/adapters/tools/mcp/connect-mcp.ts` | Connect pack specs; no `openMcpFile` | ✓ VERIFIED | Types come from the harness port. `mcp-config.ts` deleted. |
| `src/config/worker.ts` | Refuse `MIRA_MCP_CONFIG` | ✓ VERIFIED | Message matches the spec. |
| `harness/default/**/review-agent.md` | Built-in agent prompts | ✓ VERIFIED | System text matches the spec. Prompt is `review.md` plus the one replacement line. |
| `examples/cli-claude-code/` | Example in agent mode | ✓ VERIFIED | Pack mode, copied files, harness test. |
| The decision record was removed when the ADR log was cleared on 2026-12-19. | Decision record | ✓ VERIFIED | The decision record was removed when the ADR log was cleared on 2026-12-19. |

### Key Link Verification

| From | To | Via | Status | Details |
| ---- | --- | --- | ------ | ------- |
| `main.ts` | `assertHarnessFitsEngine` | startup, before `openPackTools` | WIRED | Passes the live `LlmRunner` (`name` + `capabilities`). |
| `check-engine.ts` | engine capabilities | `capabilityProblem` | WIRED | Agent needs `workspace`; `mcp` needs `tools`. Message names the pack. |
| `handle-review.ts` | agent pack files | `packFile` + `withDiff: false` | WIRED | Missing file throws `harness pack "<name>" has no <file>`. |
| `handle-review.ts` | `partitionReview` | `WHOLE_MR` vs pack budget | WIRED | Ignored and binary files are dropped in `filterChangedFiles` before the call. |
| `main.ts` | `openPackTools` | `connectMcpServers` + `secretFromEnv` | WIRED | `tools: packTools.byPack` on `executeCommand`; `packTools.close()` after `llm.close`. |
| `execute.ts` `contextFor` | pack tool map | `deps.tools.get(harness.name)` | WIRED | A pack with no entry yields `undefined`. |
| `loadWorkerConfig` | `forbidRemovedEnv` | `MIRA_MCP_CONFIG` | WIRED | Throws before the worker loop. |
| Example harness test | cli runner | `assertHarnessFitsEngine(catalog, runner)` | WIRED | Real cli capabilities, not a stub object. |

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Produces Real Data | Status |
| -------- | ------------- | ------ | ------------------ | ------ |
| `handle-review.ts` user message | rendered template + optional diff | Pack file, `promptMrView` (`baseSha` from `command.repo.diffRefs.baseSha`), workspace diff only when `withDiff` | Yes — command and pack files, not a hardcoded review | ✓ FLOWING |
| `contextFor` `tools` | `deps.tools.get(harness.name)` | `openPackTools` → `connectMcpServers` → `McpToolCatalog.list` | Yes — catalog comes from the pack's `mcp` list; packs without `mcp` are omitted | ✓ FLOWING |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
| -------- | ------- | ------ | ------ |
| Agent call, capability errors, MCP parse, pack tools, catalog routing, removed env, built-in and example harness | `node --test` on `handle-review.test.ts`, `check-engine.test.ts`, `example-harness.test.ts`, `pack-tools.test.ts`, `worker.test.ts`, `execute.test.ts`, `mcp.test.ts`, `builtin-harness.test.ts` | 103 pass, 0 fail, 1761 ms | ✓ PASS |
| Example agent files match the built-in files | `node` byte compare | prompt and system files equal | ✓ PASS |
| Agent prompt is `review.md` with one line replaced | `node` string compare | equal after replacing the `The diff is available locally` line | ✓ PASS |
| Deleted MCP config module and reference page | `existsSync` | both false | ✓ PASS |

### Probe Execution

No probe scripts are declared in the phase plans or summaries. Step 7c skipped.

| Probe | Command | Result | Status |
| ----- | ------- | ------ | ------ |
| — | — | no phase probes | SKIPPED |

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
| ----------- | ---------- | ----------- | ------ | -------- |
| AGT-01 | 06-01 | `review.mode` is `chunked` or `agent`; agent mode needs both files; built-in default ships both | ✓ SATISFIED | Truths 6 and 7 |
| AGT-02 | 06-01 | One call; ignored and binary files dropped; base and head commits and file list; no diff; retry and validate | ✓ SATISFIED | Truths 1 and 9. `filterChangedFiles` drops `isBinary` and ignored globs. Invalid replies retry up to `review.attempts` (`agent mode degrades after the pack attempt limit`). |
| AGT-03 | 06-01 | Routed packs: agent mode needs `workspace`; mismatch names the pack | ✓ SATISFIED | Truth 2 |
| MCP-01 | 06-02 | `mcp` list, nearest `extends` wins, `[]` clears, revision covers the list | ✓ SATISFIED | Truths 10 and 12 |
| MCP-02 | 06-02 | `${MIRA_MCP_<NAME>}` resolved from env or `_FILE`; other refs are errors; no worker tools points at `home/` | ✓ SATISFIED | Truths 3 and 11 |
| MCP-03 | 06-02 | Open each routed pack once; command gets its pack catalog; `MIRA_MCP_CONFIG` stops the worker | ✓ SATISFIED | Truths 3 and 4 |
| DOC-03 | 06-03 | harness reference, guide, environment, security, observability, memory bank; `mcp-config.md` deleted | ✓ SATISFIED | Truths 13, 14, and 15 |

No requirement mapped to phase 6 in `REQUIREMENTS.md` is missing from the plans. No plan requirement is missing from `REQUIREMENTS.md`.

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
| ---- | ---- | ------- | -------- | ------ |
| `docs/03-reference/harness.md` | 187 | The error-legend says `<file>` is one of the six pack files. The empty-file row on line 227 correctly includes a present optional file, and the code uses that message for `prompts/review-agent.md` and `system/review-agent.md`. | ℹ️ Info | Does not hide an error. The table row matches the code. Not a failed must-have. |
| `docs/01-concepts/domain-glossary.md` | 210 | Links to `finding-fingerprint.md`, which is not in the tree. | ℹ️ Info | Accepted out of scope in phase 5. 06-SPEC does not require that file. Not a phase 6 gap. |

No `TBD`, `FIXME`, or `XXX` markers in the harness, pack-tools, or MCP adapter files touched by this phase.

### Human Verification Required

None. The success criteria are startup checks, one model call's prompt shape, and documentation. Unit tests and the wiring in `main.ts` cover them. A live Claude Code process and a live MCP server are outside the phase acceptance checks.

### Gaps Summary

No gap blocks the phase goal. The implementation matches the roadmap success criteria and the must-haves in 06-01, 06-02, and 06-03.

Checked and not counted as gaps:

- The agent-mode test template is `agent {{mr.base_sha}} {{changed_files}}` and does not itself include the head SHA. The shipped prompt does (`commit {{mr.sha}}` and `HEAD is {{mr.sha}}`), and `mrValues` supplies `mr.sha` for every template.
- The tiny-budget test is not vacuous: the fixture diff is two unified-diff sections, and the default estimate is `bytes`, so a budget of 1 would split in chunked mode.
- `.agents/instructions/integrations.md` does not exist. Pack MCP is described in `tech-stack.md` and `architecture.md`, which is what DOC-03 asks of the memory bank.

---

_Verified: 2026-12-18T21:49:43Z_
_Verifier: Claude (gsd-verifier)_
