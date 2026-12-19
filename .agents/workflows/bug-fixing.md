# Bug fixing

Something works wrong. Find the root cause, pin it with a failing test, fix it, keep the fix
small.
Not for: a red check you just caused ([`fix-failing-checks`](../skills/fix-failing-checks/SKILL.md)
alone is enough).

```
- [ ] 1. Describe the symptom precisely
- [ ] 2. Locate the layer
- [ ] 3. Reproduce with a failing test
- [ ] 4. Fix the root cause
- [ ] 5. Verify and look for siblings
- [ ] 6. Commit and report
```

## 1. Symptom

Write down: what was expected, what happened, on which MR / event / config, and whether it is
reproducible. Without a concrete example (MR, log line, input), ask for one before guessing.
Never reproduce against live GitLab or a real model provider from the agent session.

## 2. Locate the layer

Run graphify on the symptom first (`graphify query "<symptom>"`). Typical starting points:

| Symptom | Look first at |
| --- | --- |
| A review ran but nothing appeared in the MR | `MIRA_PUBLISHER`: the default `log` is dry-run |
| No review at all after a push | `core/presence` (required CI wait), `StateStore.seen` in `core/orchestrator/pipeline.ts` (key already reviewed), webhook route in `entrypoints/api` |
| A re-review did not happen | the review key: head SHA + `promptVersion` + CI outcome (`core/idempotency`) |
| `@mira` was not answered or was misread | `classifyNote` in `src/core/chatops/` |
| Wrong, duplicate, or noisy findings | `worker/handlers/review/` (partition, aggregate, normalize), then the pack in `harness/default/` ([`harness-change.md`](harness-change.md)) |
| Findings in the wrong order or place | `core/findings/`, `adapters/publisher/gitlab/` |
| A command retried, stuck, or timed out | `CommandLedger` and its sweeper; `failure.code` classes in `docs/03-reference/worker-contract.md` |
| A process exits at startup | `src/config/` validation; the error names the variable |
| A secret or diff text in logs | `src/observability` redaction |

State a one-line hypothesis before reading further.

## 3. Reproduce

Write the failing test first ([`testing`](../agents/testing.md)): smallest input, port fakes from
`src/core/ports/fakes/` or `src/worker/testing/fakes.ts`, contract fixtures from
`src/contracts/worker/`. Run it and see it fail for the reason you expect:

```bash
node --test src/path/to/file.test.ts
```

If the bug cannot be reproduced in a unit test (transport, ledger), say so and check whether
`test/integration/*` covers it; that suite is outside `npm test`.

## 4. Fix

Change the smallest thing that makes the test pass, in the layer that owns the behavior. Do not
patch a symptom in an adapter when the decision lives in core.

Stop and ask ([`autonomous-task`](../skills/autonomous-task/SKILL.md) §3) when the right fix
changes the idempotency key, the contract, the store schema, or live GitLab write behavior.

## 5. Verify and look for siblings

- Run [`verify-change`](../skills/verify-change/SKILL.md).
- Search for the same pattern elsewhere (`graphify explain "<concept>"`, then `rg`). Fix siblings in
  the same commit only when they are the same bug; otherwise list them in the report.
- If the bug came from a wrong doc, fix the doc too.

## 6. Commit and report

`fix(scope): <what is now correct>`; the body says the cause and how the test pins it. Report in
the format of `autonomous-task` §8, with the root cause in "Changes".

## Done when

- A test fails without the fix and passes with it.
- The root cause is named, not only the symptom.
- typecheck, lint, test are green.
