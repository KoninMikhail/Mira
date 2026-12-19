# Feature development

New behavior in Mira, from request to a committed, green change.
Not for: prompt-only changes ([`harness-change.md`](harness-change.md)), fixes
([`bug-fixing.md`](bug-fixing.md)).

```
- [ ] 1. Scope and acceptance criteria
- [ ] 2. Stop gate
- [ ] 3. Design note (architect)
- [ ] 4. ADR gate
- [ ] 5. Implement in increments (development)
- [ ] 6. Tests (testing)
- [ ] 7. Verify, docs, graph
- [ ] 8. Commit and report
```

## 1. Scope

Restate the goal and the user-visible effect in two or three sentences: what a GitLab user or an
operator sees differently. Write acceptance criteria as checks you can run (a test, a config
that parses, a log line from `LogPublisher`).

Check the product boundaries first. Mira is advisory and never blocks a merge, is not
CI, has no task tracker, and has no GitLab CI deploy pipeline. A
request that crosses one of these goes back to the user before anything else.

## 2. Stop gate

Use the table in [`autonomous-task`](../skills/autonomous-task/SKILL.md) §3. The triggers that
features hit most often: a new dependency, a contract bump, a store schema change, anything that
feeds the review idempotency key, live GitLab write behavior. Ask in one batch, with options and
a recommendation.

## 3. Design note

Required when the change crosses modules or touches a port, the contract, config, or the
idempotency key. Follow [`architect`](../agents/architect.md) and keep the note in the chat.

Where things usually land:

| Feature kind | Place | Pull in |
| --- | --- | --- |
| Review decision (when, whether, what key) | `src/core/orchestrator/`, `core/presence`, `core/idempotency` | idempotency impact in the note |
| ChatOps command or alias | `src/core/chatops/` (`classifyNote`), dispatch in `core/assistant` | bot copy in `locales/ru` and `locales/en` |
| Policy option (triggers, globs, budget, model) | `src/core/policy/`, `src/config/policy-config.ts` | [`add-config-field`](../skills/add-config-field/SKILL.md) |
| New env var | `src/config/<area>.ts` | [`add-config-field`](../skills/add-config-field/SKILL.md) |
| Review execution (partition, aggregate, normalize) | `src/worker/handlers/review/` | worker fakes |
| New external system | port in `src/core/ports/` or `src/worker/ports/` + adapter in `src/adapters/*` | wiring only in the two composition roots |
| New field between core and worker | `src/contracts/worker/` | [`worker-contract-change.md`](worker-contract-change.md) |

## 4. ADR gate

`.cursor/rules/adr.mdc`: two or more viable approaches, a rejected convention, or a change to
auth, deploy, contract, migration, or the queue needs an ADR. Propose it to the user; write it
with [`create-adr`](../skills/create-adr/SKILL.md) only after approval.

## 5. Implement

Follow [`development`](../agents/development.md). Small steps that each compile. Helpers come
from `src/shared`; `process.env` only in `src/config`
([`conventions.md`](../instructions/conventions.md)). Old deviations in files you touch go into a
separate `refactor(…)` commit ([`refactor-to-conventions`](../skills/refactor-to-conventions/SKILL.md)).

Independent parts with disjoint files can fan out with
[`parallel-composer`](../skills/parallel-composer/SKILL.md) (manual invocation only).

## 6. Tests

Follow [`testing`](../agents/testing.md): port fakes, no network, the happy path and the failure
path. A change in review output also runs the golden tests in `src/entrypoints/parity/`.

## 7. Verify, docs, graph

Run [`verify-change`](../skills/verify-change/SKILL.md); on red, run
[`fix-failing-checks`](../skills/fix-failing-checks/SKILL.md). Update the `docs/NN-*/` file that
describes the behavior (env → `03-reference/environment.md`, policy → `policy-config.md`, flow →
`04-architecture/`). Run `graphify update .`.

## 8. Commit and report

`feat(scope): …`, one commit per green step ([`commit-messages`](../skills/commit-messages/SKILL.md)).
A removed env var or policy field is `feat(scope)!:` with a `BREAKING CHANGE:` footer. Report in
the format of `autonomous-task` §8.

## Done when

- Acceptance criteria are met and shown by tests.
- typecheck, lint, test are green; docs match the code.
- Every decision made without asking is listed in the report.
