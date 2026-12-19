# GSD Roadmap: runtime

## Milestones

- ✅ **v1.0 model-harness** — Phases 1–6. [Requirements](./REQUIREMENTS.md)

## v1.0 model-harness

**Status:** Phases 1–6 are done. Milestone v1.0 model-harness is complete.

**Starts after:** core milestone v1.1 (core Phases 5 and 6) is merged. Both workstreams edit `src/entrypoints/main.ts`, `src/config/policy-config.ts`, `src/adapters/operator/*`, `deploy/*`. Every Task 0 checks this.

### Strategy

- **Core says what, the worker says how.** A command carries the task (MR, diff refs, CI, project policy). Everything that depends on the model or the engine (system strings, prompt templates, budget, retries, request params, CLI invocation) is a harness pack inside the worker container.
- **The harness is a directory.** `harness.yml` maps model ids to packs; a pack is a folder of Markdown files plus an optional `pack.yml`. The image ships one; operators mount their own over `MIRA_HARNESS_DIR`.
- **Extension points are public API.** The wire contract (schema v2), the harness format (`version: 1`), and the engine factory map are what third parties build on. Strict parsing with precise errors everywhere.
- **Pure core, thin adapters.** Harness resolution is pure (`src/worker/harness/`); the filesystem loader is an adapter (`src/adapters/harness/fs/`).
- **One worker, many engines.** Engines declare capabilities (`workspace`, `tools`); packs choose the strategy (`review.mode`) and tools (`mcp`); the worker checks the fit at startup. Images may differ, code does not.
- **Each plan leaves the tree green.** Phase 1 switches the worker to packs while the contract still carries the old fields; Phase 2 removes them.
- Use `--ws runtime`. Plans follow [PLAN-CONVENTIONS.md](../worker/PLAN-CONVENTIONS.md); the phase spec's **Interfaces** section replaces `INTERFACES.md`.

### Phases

- [x] **Phase 1: Harness packs in the worker** (HAR-01 … HAR-06, HAR-07 worker part, DOC-01)
- [x] **Phase 2: Contract v2 and a harness-agnostic core** (CON-01 … CON-05, HAR-07 rest)
- [x] **Phase 3: Engine registry and pack params** (ENG-01 … ENG-04)
- [x] **Phase 4: Generic CLI engine** (CLI-01 … CLI-04, DOC-01)
- [x] **Phase 5: Docs, deploy, memory bank** (DOC-02)
- [x] **Phase 6: Agent review mode and MCP servers in packs** (AGT-01 … AGT-03, MCP-01 … MCP-03, DOC-03)

```mermaid
flowchart LR
    C[core v1.1 merged] --> P1[1 Harness packs]
    P1 --> P2[2 Contract v2]
    P2 --> P3[3 Engines + params]
    P3 --> P4[4 CLI engine]
    P4 --> P5[5 Docs]
    P5 --> P6[6 Agent mode + pack MCP]
```

### Phase 1: Harness packs in the worker

**Spec:** [phases/01-harness-packs/01-SPEC.md](phases/01-harness-packs/01-SPEC.md) (wins over this roadmap). **Plans (3):** [01-01](phases/01-harness-packs/01-01-PLAN.md), [01-02](phases/01-harness-packs/01-02-PLAN.md), [01-03](phases/01-harness-packs/01-03-PLAN.md).

**Goal:** the worker takes system strings, prompts, review budget, attempts, and the rules limit from a harness pack chosen by model id. The wire contract is unchanged; the worker ignores `policy.contextBudget` and `policy.profile`.

**Success criteria:**

1. A worker with no harness env loads the built-in `harness/` and reviews as before, minus profile text.
2. Mounting a directory with a pack for model `X` changes the prompt only for commands with model `X`.
3. A broken `harness.yml` or pack stops the worker at startup with a `harness: ` error.
4. `result.promptRevision` is `<pack>@<sha8>`.

### Phase 2: Contract v2 and a harness-agnostic core

**Spec:** [phases/02-contract-v2/02-SPEC.md](phases/02-contract-v2/02-SPEC.md). **Plans (3):** [02-01](phases/02-contract-v2/02-01-PLAN.md), [02-02](phases/02-contract-v2/02-02-PLAN.md), [02-03](phases/02-contract-v2/02-03-PLAN.md).

**Goal:** core holds no prompt, profile, or harness knowledge. Breaking: commits carry `BREAKING CHANGE` footers.

**Success criteria:**

1. Core and worker exchange `schemaVersion: 2`; a v1 message is rejected.
2. `rg -n "profile" src/core src/contracts` → no match; core reads no file under `prompts/`, `profiles/`, or `harness/`.
3. A policy file with `profile` or `context_budget` fails at load and names the key.
4. Operator MCP lists no harness tools.

### Phase 3: Engine registry and pack params

**Spec:** [phases/03-engines/03-SPEC.md](phases/03-engines/03-SPEC.md). **Plans (2):** [03-01](phases/03-engines/03-01-PLAN.md), [03-02](phases/03-engines/03-02-PLAN.md).

**Goal:** `WORKER_ENGINE` picks the engine; packs carry `engines` and `params`; DeepSeek is a pack, not a code path.

**Success criteria:**

1. `WORKER_PROVIDER=openai` fails at startup with the rename message.
2. A pack with `params: { temperature: 0.1 }` sends `temperature` to an OpenAI-compatible API.
3. A pack with `params` on a `cursor` worker fails at startup.
4. A command for a pack with `engines: [anthropic]` on an `openai` worker returns `invalid-command`.

### Phase 4: Generic CLI engine

**Spec:** [phases/04-cli-engine/04-SPEC.md](phases/04-cli-engine/04-SPEC.md). **Plans (2):** [04-01](phases/04-cli-engine/04-01-PLAN.md), [04-02](phases/04-cli-engine/04-02-PLAN.md).

**Goal:** `WORKER_ENGINE=cli` runs any command-line agent described by a pack.

**Success criteria:**

1. A fake CLI (Node script) reviews through the real worker runtime in tests.
2. The CLI sees only the allowlisted env and a fresh `HOME` seeded from the pack.
3. A hanging CLI is killed at the deadline.
4. `examples/cli-claude-code/` builds on top of the worker image.

### Phase 5: Docs, deploy, memory bank

**Spec:** [phases/05-docs/05-SPEC.md](phases/05-docs/05-SPEC.md). **Plans (2):** [05-01](phases/05-docs/05-01-PLAN.md) (done), [05-02](phases/05-docs/05-02-PLAN.md) (done).

**Goal:** an outside user can mount a harness, add a model, run a CLI worker, and write their own worker from the docs alone.

**Success criteria:**

1. `docs/03-reference/harness.md` documents every key and error of the format.
2. `docs/03-reference/review-profiles.md` is gone and nothing links to it.
3. The memory bank describes harness packs, engines, and contract v2.

### Phase 6: Agent review mode and MCP servers in packs

**Spec:** [phases/06-agent-and-tools/06-SPEC.md](phases/06-agent-and-tools/06-SPEC.md). **Plans (3):** [06-01](phases/06-agent-and-tools/06-01-PLAN.md) (done), [06-02](phases/06-agent-and-tools/06-02-PLAN.md) (done), [06-03](phases/06-agent-and-tools/06-03-PLAN.md) (done).

**Goal:** a pack uses what its engine can do: agent engines review the whole MR from the checkout in one call; HTTP engines get MCP tools declared in the pack. Breaking: `MIRA_MCP_CONFIG` is removed.

**Success criteria:**

1. A pack with `review.mode: agent` on a `cli` worker makes one model call per MR, without the diff in the prompt.
2. The same pack on an `openai` worker stops startup with the workspace-capability error.
3. A pack with `mcp:` gives its commands the servers' tools on an `openai` worker; on a `cli` worker it stops startup and points to `home/`.
4. `MIRA_MCP_CONFIG` stops the worker with a removal message.
5. The Claude Code example runs in agent mode.
