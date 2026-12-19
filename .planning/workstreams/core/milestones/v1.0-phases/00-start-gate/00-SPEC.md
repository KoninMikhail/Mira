# Phase 0 spec: start gate

**Requirements:** RM-00 · **Depends on:** worker plan 07-02 signed off · **Changes live behavior:** no — evidence only

## Goal

Record evidence that production `api` and `orchestrator` run worker-only: `MIRA_EXECUTION` unset or `worker`, and `MIRA_EXECUTION_PROJECTS` unset. Phase 0 is an evidence record. It does not authorize deleting the inline path. Phases 1–4 already removed that path. On 2026-12-18 the human closed this gate as-is. `00-01-SUMMARY.md` records `Decision: go` and lists the checks that were not run. No production env or soak numbers were invented.

## Decisions taken in this spec

- **The worker cutover summary is the primary evidence.** Once a human runs worker plan 07-02, `.planning/workstreams/worker/phases/07-cutover/07-02-SUMMARY.md` records a worker-only soak and an image-tag rollback drill. It does not contain a shadow parity table. Phase 0 checks that the Sign-off section exists and states the human's acceptance and the agreed S0–S5 values. S5 is the image-tag drill, not an inline abandon.
- **There is no project allowlist.** Core always dispatches to the worker. `MIRA_EXECUTION` other than unset or `worker` throws at startup (`src/config/execution.ts`). A non-empty `MIRA_EXECUTION_PROJECTS` throws. The gate passes for that variable only when it is unset on both `api` and `orchestrator`. A listed project is a fail. Do not widen an allowlist. An empty `MIRA_EXECUTION_PROJECTS` is not "all projects" and is not a pass.
- **Shadow mode is retired.** "Inline counters" are log counts. The metric registry is in-memory only: nothing reads `snapshot()` and there is no `/metrics` endpoint, so `reviews_total` and the other counters are not observable in production. Evidence is the count of log lines that only the inline path emits (table below), from the core containers, over the 07-02 window.
- **The rollback evidence is the worker image tag** (runbook §8). Phase 0 checks that this section exists and that 07-02 records that image-tag drill. Rollback-to-inline is not the gate.
- **`.env.example` is not a gate item.** Phase 0 checks `deploy/` files only (R1).
- **F1–F3 are recorded, not gating.** Phase 1 already shipped. F2 and F3 confirm the live process (`MIRA_STORE=postgres` on `api` and `orchestrator`, and whether anything still sends `LLM_API_KEY` to `PUT /admin/secrets`). They do not block a future deletion. F1 records whether core roles set `MIRA_MCP_CONFIG` and the last `mcp.tools` count.

## Behavior (gate checks)

| # | Check | Pass |
| --- | --- | --- |
| E1 | `07-02-SUMMARY.md` exists and its Sign-off section has the human's acceptance and the agreed S0–S5 values. S5 is the image-tag drill, not an inline abandon | present |
| E2 | Prod `api` and `orchestrator`: `MIRA_EXECUTION` unset or `worker` | both |
| E3 | Prod `api` and `orchestrator`: `MIRA_EXECUTION_PROJECTS` unset. A listed project is a fail | both unset |
| E4 | At least 7 calendar days and at least 20 succeeded non-shadow `review` rows in the 07-02 window. The 07-02 S0 window (10 days, 50 reviews, 10 assistant commands) satisfies this when that summary exists. Do not treat the window as already elapsed | holds when the summary records it |
| L1 | Log lines with `msg` in `review.done`, `review.normalized`, `review.empty`, `review.unavailable`, `review.unit.error` (inline review path only) in the window, any role | 0 |
| L2 | `role = api` lines with `msg` in `assistant.reply`, `assistant.reply.dry_run`, `assistant.rewrite_description`, `assistant.rewrite_description.dry_run`, `assistant.empty_reply` (inline assistant only; the result handler logs the same names from `orchestrator`) | 0 |
| L3 | `review.dispatch_fallback` (orchestrator) and `role = api` `dispatch.no_diff_refs` (each one ran inline) | 0, or the human accepts the count in writing |
| D1 | SQL: open rows `command_id LIKE 'shadow:%'` and `status IN ('dispatched','retry-wait')` | 0 |
| D2 | SQL: stuck rows and duplicate publications for the window (runbook §9 S1 and D1) | 0 rows |
| R1 | No inline or shadow execution value in `deploy/` | no match |
| R2 | Runbook §8 "Worker-only rollback (image tag)" exists, and 07-02 records that image-tag drill | both |
| F1 | Core roles `api` and `orchestrator`: `MIRA_MCP_CONFIG` set? Last `mcp.tools` log `count` | recorded (not gating) |
| F2 | Prod `api` and `orchestrator`: `MIRA_STORE` | recorded (not gating). Expected `postgres`. Phase 1 already shipped; this confirms the live process and does not block a future deletion |
| F3 | Any script, CI job, or operator routine calls `PUT /admin/secrets` with `LLM_API_KEY` | recorded (not gating). Phase 1 already shipped; this confirms the live process and does not block a future deletion |

## Out of scope

- Any change to code, deploy files, `.env.example`, or docs.
- Setting `MIRA_EXECUTION` to `inline` or `shadow`, or setting `MIRA_EXECUTION_PROJECTS`.
- A shadow parity table.
- Treating this phase as permission to delete the inline path.
- Metrics with an execution label (worker follow-up).

## Acceptance

- `00-01-SUMMARY.md` lists E1–F3. Checks that were not run say so. No output is invented.
- The summary ends with `Decision: go` from the human's 2026-12-18 words.
- `STATE.md` of the core workstream records that the gate is closed as-is.

## Plans

- [x] [00-01](./00-01-PLAN.md) — closed as-is on 2026-12-18; unrun checks stay unrun
