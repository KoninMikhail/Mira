# Workflows

A workflow is the order of steps for one kind of task. It says *what to do next* and links to
the role prompts in [`../agents/`](../agents/) and the skills in [`../skills/`](../skills/) for
*how*. Workflows do not repeat those files; when they disagree, the skill or role wins and the
workflow gets fixed.

Every workflow assumes you already read the memory bank ([`../README.md`](../README.md)) and run
graphify before Read/Grep (`.cursor/rules/graphify.mdc`).

## Pick a workflow

| Task | Workflow |
| --- | --- |
| New behavior: a feature, a ChatOps command, a policy option, an integration | [`feature-development.md`](feature-development.md) |
| Something works wrong: a review not posted, bad findings, a crash, a red test | [`bug-fixing.md`](bug-fixing.md) |
| Change what the model is told or how a pack is tuned (`harness/`) | [`harness-change.md`](harness-change.md) |
| Change a worker command or result shape (`src/contracts/worker/`) | [`worker-contract-change.md`](worker-contract-change.md) |
| Add an LLM engine or change an existing adapter (`src/adapters/llm/`) | [`llm-engine.md`](llm-engine.md) |
| "Update memory bank" or docs drifted from the code | [`memory-bank-sync.md`](memory-bank-sync.md) |
| Clean up code to [`conventions.md`](../instructions/conventions.md): barrels, one unit per file, `shared`, `process.env` | [`conventions-cleanup.md`](conventions-cleanup.md) |

A task that fits two workflows (a feature that also changes the contract) follows the broader
one and pulls in the steps of the narrower one at the matching point.

## Shared rules

- Unsupervised runs go through [`autonomous-task`](../skills/autonomous-task/SKILL.md). Its stop
  gate applies to every workflow here.
- Snapshot the tree first (`git status --short`). Pre-existing changes belong to the user.
- Every commit is green: [`verify-change`](../skills/verify-change/SKILL.md), then
  [`commit-messages`](../skills/commit-messages/SKILL.md). No push, no release without a request.
- Task status lives in the chat or the MR. Never write it into `.agents/` or `docs/`.
