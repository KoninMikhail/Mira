---
workstream: runtime
created: 2026-12-15
gsd_state_version: 1.0
milestone: v1.0
milestone_name: model-harness
current_phase: 06
current_plan: 3
status: completed
stopped_at: "Completed 06-03 on 2026-12-19. Runtime milestone v1.0 model-harness is complete."
last_updated: "2026-12-18T21:42:00.000Z"
last_activity: 2026-12-19
progress:
  total_phases: 6
  completed_phases: 6
  total_plans: 15
  completed_plans: 15
  percent: 100
---

# Project State

## Current Position

Phase: 06 (agent review mode and MCP servers in packs) — COMPLETE
Plan: 06-03 of 3 done
**Status:** Milestone v1.0 model-harness is complete. No incomplete plan.
**Current Phase:** 06
**Last Activity:** 2026-12-19
**Last Activity Description:** the harness docs record agent mode and pack MCP; the Claude Code example reviews in agent mode

## Progress

**Phases Complete:** 6 / 6
**Plans Complete:** 15 / 15
**Current Plan:** 06-03 (last plan, done)

## Accumulated Context

### Decisions

- 2026-12-18: The harness lives in the worker container, not in core. Reason: Mira is open source with several worker kinds (SDK and CLI); CLI agents have tool-specific file trees that core cannot assemble. Core sends the task; the worker decides how to run it.
- 2026-12-18: The harness revision is provenance, not part of the idempotency key. A harness edit does not trigger re-review; `@mira review` or a new commit does. Auto re-review is in Future.
- 2026-12-18: Stack profiles are removed. `context_budget` moves from the policy file to the pack (`review.maxChunkTokens`, `review.estimate`).
- 2026-12-18: One worker runs one engine. The engine is chosen by `WORKER_ENGINE`; packs may restrict themselves with `engines`.
- 2026-12-18: A mounted harness replaces the built-in one; no merge of two directories. No hot reload.
- 2026-12-18: Operator MCP loses harness editing; policy editing stays. Class renames are in Future.
- 2026-12-18: One generic `cli` engine (argv, stdin prompt, stdout answer) instead of one adapter per CLI. Claude Code ships as an example pack.
- 2026-12-18: Phase order keeps the tree green: the worker switches to packs (Phase 1) before the contract drops the old fields (Phase 2).
- 2026-12-18: Worker messages are schema v2. The policy snapshot is locale, strictness, ignoredGlobs, and maxFindings. Results carry harnessRevision. Core logs review.harness and does not compare it with the review key. profile stays on ProjectPolicy until 02-03.
- 2026-12-18: Operator MCP no longer registers read_harness or write_harness. Policy tools stay. FilePolicyHarnessEditor takes only policyPath. harnessFingerprint stays exported until 02-03.
- 2026-12-18: ProjectPolicy has no profile. A policy file that still has the key fails at load. The review key version is the constant review.v5 plus the CI suffix. prompts/ and profiles/ are deleted. Core and dev images do not copy them. The worker image still copies harness/.
- 2026-12-18: No separate worker kinds for CLI and HTTP engines. Engines declare capabilities; packs choose `review.mode` (chunked / agent) and `mcp` servers; the worker checks the fit at startup (Phase 6). Images may differ, code does not.
- 2026-12-18: MCP servers move from `MIRA_MCP_CONFIG` into packs; secrets are `${MIRA_MCP_*}` references. Agent engines configure their own MCP in `home/`.
- 2026-12-18: The workstream starts after core v1.1 is merged because both edit `main.ts`, `policy-config.ts`, operator adapters, and `deploy/`.
- 2026-12-18: Startup checks only routed packs (default plus `harness.yml` models). A model-specific pack that does not support the engine fails that command with `invalid-command` / `model` and does not call the model. Engines do not read params yet.
- 2026-12-18: `WORKER_ENGINE` selects the runner from `ENGINE_FACTORIES`. A set `WORKER_PROVIDER` or a non-empty `WORKER_OPENAI_PROFILE` refuses startup. `finish_reason: length` is truncated for every OpenAI model.
- 2026-12-18: OpenAI and Anthropic copy pack params into the request body. Keys the runner sets are reserved and rejected by `validateParams`. DeepSeek thinking is the built-in `deepseek` pack, not a runner profile.
- 2026-12-18: One `cli` runner spawns `params.command` without a shell. A pack `home/` is digested, inherited along `extends`, and copied to a fresh HOME per run. On Windows, PATH and SYSTEMROOT are read from the host env case-insensitively because the worker copies `process.env` into a plain object.
- 2026-12-18: The Claude Code example is a harness plus a Dockerfile on the worker image. Its flags and `settings.json` keys are not verified against a live CLI. The image was not built in 04-02 because the Docker daemon was not running.
- 2026-12-18: Docs quote the code. Policy rejects `context_budget` and `contextBudget` as two errors. Core ignores `MIRA_PROFILES_DIR`; the worker refuses it. `REVIEW_KEY_VERSION` is `review.v5`.
- 2026-12-18: Architecture and operations docs put prompts and model settings in the worker harness. The review key stays `review.v5` plus a CI suffix. Core logs `review.harness` and does not fold the harness revision into the key.
- 2026-12-18: Production compose keeps the image harness. A custom harness is a commented `MIRA_HARNESS_DIR` and a read-only volume. `WORKER_LLM_BASE_URL` is optional in compose because only the openai engine requires it.
- 2026-12-18: `review.mode` defaults to `chunked`. Agent mode is one model call for the whole MR, only when the engine has workspace access, and the diff stays out of the prompt. The built-in default pack stays chunked and ships both agent files. MCP is 06-02.
- 2026-12-18: MCP servers are a pack `mcp` list. The revision hashes the unresolved text. The worker resolves `${MIRA_MCP_*}` at startup, opens each routed pack once, and gives a command that pack's catalog. `MIRA_MCP_CONFIG` stops the worker. Docs stay with 06-03.
- 2026-12-19: One worker checks `review.mode` and `mcp` against engine capabilities. The Claude Code example reviews in agent mode; CLI MCP stays in the pack `home/`.

### Blockers/Concerns

- Core v1.1 was treated as merged for 01-01. `policy-config.ts` still rejects a removed `discovery` key. `src/entrypoints/poller` is absent.
- Claude Code CLI flags in the Phase 4 example are not verified live.
- `docs/01-concepts/domain-glossary.md` still links to `finding-fingerprint.md`, which is not in the tree. Phase 5 left that out of scope. The link checker reports those two links and nothing else.
- The worker image was not built in 01-03: the Docker CLI is installed, but the daemon was not running.

## Session Continuity

**Stopped At:** 06-03 complete. Runtime workstream has no incomplete plan.
**Resume File:** None
