# Phase 6 spec: agent review mode and MCP servers in packs

**Requirements:** AGT-01 … AGT-03, MCP-01 … MCP-03, DOC-03. **Depends on:** Phase 5 done.

**How to execute:** read [PLAN-CONVENTIONS.md](../../../worker/PLAN-CONVENTIONS.md) once. The **Interfaces** section below is exact: names, signatures, file paths, error texts, log events, env names. If a plan and this spec disagree, this spec wins. If something is not covered, stop and ask.

## Goal

Engines differ in what they can do. HTTP engines (`openai`, `anthropic`) see only the prompt; the worker runs their tool loop. Agent engines (`cursor`, `opencode`, `cli`) work inside the checkout and bring their own tools. One worker codebase serves both; the pack says how to use the engine:

- `review.mode: agent` — one model call for the whole MR; the agent reads the change from the checkout instead of getting the diff in the prompt.
- `mcp:` — MCP servers whose tools the worker offers to HTTP engines. Agent engines configure their own MCP servers in the pack's `home/`.

## Decisions taken in this spec

1. **One worker, capability-checked packs.** No separate worker kinds. `LlmRunner.capabilities` (exists today: `workspace`, `jsonSchema`, `tools`) is checked against every routed pack at startup.
2. **`review.mode`** is `chunked` (default, today's behavior) or `agent`. `agent` needs `capabilities.workspace`; `maxChunkTokens` and `estimate` are then ignored.
3. **Agent mode has its own two files**, optional for packs that never use it: `system/review-agent.md`, `prompts/review-agent.md`. A pack with `review.mode: agent` must have both after inheritance. The built-in `default` pack ships both, so `extends: default` is enough.
4. **Agent mode still filters and validates.** Ignored and binary files are dropped before the call (same filter as chunked mode); no reviewable file → the same empty result as today. The reply is parsed, retried, and normalized exactly like a chunked unit.
5. **New placeholder `{{mr.base_sha}}`** (diff base commit) for every template. The checkout already contains it (`requireCommit` in the git workspace).
6. **`mcp:` in `pack.yml`** replaces `MIRA_MCP_CONFIG`. The server fields are today's (`name`, `transport`, `command`, `args`, `env`, `url`, `headers`, `tools`). The nearest pack in the chain that sets `mcp` wins as a whole list; `mcp: []` switches inherited servers off.
7. **Secrets are references.** In `env` and `headers` values, `${MIRA_MCP_<NAME>}` is replaced at startup from the worker environment (`MIRA_MCP_<NAME>` or `MIRA_MCP_<NAME>_FILE`). Other `${...}` references are a harness error. The revision hashes the unresolved text, so it never contains a secret.
8. **`mcp` needs `capabilities.tools`.** A routed pack with servers on an engine without worker tools is a startup error that points to `home/`.
9. **Connections are opened once at startup**, one set per routed pack that supports the engine and has servers, and closed on shutdown. A server that fails to connect stops the worker (today's behavior).
10. **Phase 6 ships after Phase 5** and updates the docs it touches itself.

## Interfaces

### Port `src/worker/ports/harness.ts` (additions)

```ts
export const OPTIONAL_HARNESS_FILES = ['system/review-agent.md', 'prompts/review-agent.md'] as const;
export type OptionalHarnessFile = (typeof OPTIONAL_HARNESS_FILES)[number];
export type PackFiles = Readonly<Record<HarnessFile, string>> &
  Readonly<Partial<Record<OptionalHarnessFile, string>>>;

export type ReviewMode = 'chunked' | 'agent';

export interface ReviewSettings {
  // existing fields …
  mode: ReviewMode;
}

export interface McpStdioServerSpec {
  name: string;
  transport: 'stdio';
  command: string;
  args: readonly string[];
  /** Values may contain `${MIRA_MCP_*}` references, resolved at startup. */
  env: Readonly<Record<string, string>>;
  tools?: readonly string[];
}

export interface McpHttpServerSpec {
  name: string;
  transport: 'http';
  url: string;
  /** Values may contain `${MIRA_MCP_*}` references, resolved at startup. */
  headers: Readonly<Record<string, string>>;
  tools?: readonly string[];
}

export type McpServerSpec = McpStdioServerSpec | McpHttpServerSpec;

export interface HarnessPack {
  // existing fields …
  readonly files: PackFiles;            // type widened
  /** MCP servers for engines with worker tools; `[]` when none. */
  readonly mcp: readonly McpServerSpec[];
}

export interface RawPack {
  // existing fields …
  files: Partial<Record<HarnessFile | OptionalHarnessFile, string>>;  // type widened
}
```

### Harness format additions (`pack.yml`)

| Key | Type | Rule | Error (after `harness: pack "<name>": `) |
| --- | --- | --- | --- |
| `review.mode` | string | `chunked` or `agent` | `review.mode must be chunked or agent` |
| `mcp` | list | see below | see below |

`mcp` errors (`<i>` is the list index):

| Case | Error (after `harness: pack "<name>": `) |
| --- | --- |
| not a list | `mcp must be a list` |
| item not a mapping | `mcp[<i>] must be a mapping` |
| `name` missing or not matching `^[A-Za-z][A-Za-z0-9_-]{0,31}$` | `mcp[<i>].name must be a letter followed by up to 31 letters, digits, "_" or "-"` |
| `transport` other than `stdio` / `http` | `mcp[<i>].transport must be stdio or http` |
| key not allowed for the transport (stdio: `name`, `transport`, `command`, `args`, `env`, `tools`; http: `name`, `transport`, `url`, `headers`, `tools`) | `mcp[<i>]: unknown key "<key>"` |
| `command` missing or empty | `mcp[<i>].command must be a non-empty string` |
| `args` not a list of strings | `mcp[<i>].args must be a list of strings` |
| `env` not a mapping of `^[A-Za-z_][A-Za-z0-9_]*$` names to strings | `mcp[<i>].env must map variable names to strings` |
| `url` not an `http:` / `https:` URL | `mcp[<i>].url must be an http(s) URL` |
| `headers` not a mapping of non-empty names to strings | `mcp[<i>].headers must map names to strings` |
| `tools` not a non-empty list of non-empty strings | `mcp[<i>].tools must be a non-empty list of tool names` |
| a `${X}` in an `env` / `headers` value where `X` does not match `^MIRA_MCP_[A-Z0-9_]+$` | `mcp[<i>].<env\|headers>.<key>: "${X}" is not allowed; use ${MIRA_MCP_<NAME>}` |
| two servers with the same name | `mcp: duplicate server name "<name>"` |

Build error (after inheritance; prefix `harness: pack "<name>": `):

| Case | Error |
| --- | --- |
| `review.mode: agent` and one of the agent files missing | `review.mode agent needs system/review-agent.md and prompts/review-agent.md` |
| an optional file present but empty after `trim()` | `<file> is empty` (same text as for required files) |

Inheritance: `review.mode` key by key like the other `review` keys. Optional files file by file like the required ones. `mcp` from the nearest pack in the chain whose config has the key; `[]` when none.

Revision: `packRevision` hashes, in addition to what Phases 1–4 hash: `review` array gets `content.review.mode` appended; `optionalFiles: OPTIONAL_HARNESS_FILES.map((file) => [file, content.files[file] ?? null])`; `mcp: content.mcp`.

### Pure module additions `src/worker/harness/`

| File | Contents |
| --- | --- |
| `defaults.ts` | `DEFAULT_REVIEW_SETTINGS` gets `mode: 'chunked'`; `MCP_SERVER_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/`; `MCP_REF_PATTERN = /\$\{([^}]*)\}/g`; `MCP_REF_NAME_PATTERN = /^MIRA_MCP_[A-Z0-9_]+$/` |
| `mcp.ts` (new) | `parseMcpServers(where: string, value: unknown): McpServerSpec[]` — every `mcp` error above |
| `manifest.ts` | `REVIEW_KEYS` adds `mode`; `parseReview` reads it; `PACK_KEYS` adds `mcp`; `PackConfig` gets `mcp?: McpServerSpec[]` |
| `revision.ts` | `PackContent.files: PackFiles`; `PackContent.mcp: readonly McpServerSpec[]`; hash as above |
| `build-catalog.ts` | optional files; agent-mode file check; `mcp` inheritance |
| `check-engine.ts` | `EngineInfo` gets `readonly capabilities: { readonly workspace: boolean; readonly tools: boolean }`; two more checks (below) |

`assertHarnessFitsEngine` adds, for every routed pack that supports the engine, after the params check, in this order:

| Case | Message (prefix `harness: pack "<name>": `) |
| --- | --- |
| `review.mode === 'agent'` and `!capabilities.workspace` | `review.mode agent needs an engine with workspace access; engine "<engine>" has none` |
| `mcp.length > 0` and `!capabilities.tools` | `mcp servers are set, but engine "<engine>" runs its own tools; configure them in the pack home/ instead` |

### Templates

- `PromptMrView` (`src/worker/shared/render-template.ts`) gets `baseSha: string`; `promptMrView` sets it from `command.repo.diffRefs.baseSha`; `mrValues` adds `'mr.base_sha': mr.baseSha`.
- `buildUnitContext` (`src/worker/handlers/review/partition.ts`) copies `baseSha`.

### Review handler (`src/worker/handlers/review/handle-review.ts`)

- `const WHOLE_MR = { maxChunkTokens: Number.MAX_SAFE_INTEGER, estimate: 'bytes' } as const;`
- Agent mode: `partitionReview` with `contextBudget: WHOLE_MR` (one unit or none); template `prompts/review-agent.md`; system `system/review-agent.md` (trimmed); the user message has **no** `# Unified diff` block; tools, params, `homeDir`, `workspaceDir` as in chunked mode.
- Chunked mode: unchanged.
- A missing agent file at run time (cannot happen after the build check) throws `Error('harness pack "<name>" has no <file>')`.

### Built-in harness

- `harness/default/system/review-agent.md`:
  ```text
  You work inside a read-only checkout of the repository at the merge request head commit. Read files and run read-only git commands to inspect the change. Do not modify files, create commits, or use the network. A review is one JSON object, and your final answer contains nothing else.
  ```
- `harness/default/prompts/review-agent.md`: a copy of `harness/default/prompts/review.md` with the one line that starts with `The diff is available locally` replaced by:
  ```text
  The diff is not included in this prompt. HEAD is {{mr.sha}}. For each file above, run `git diff {{mr.base_sha}} {{mr.sha}} -- <path>` and read the surrounding code where it matters. Comment only on lines changed in that diff.
  ```

### Worker MCP wiring

- `src/adapters/tools/mcp/connect-mcp.ts`: `connectMcpServers(servers: readonly McpServerSpec[]): Promise<McpToolCatalog>` (types from `../../../worker/ports/harness.ts`); `openMcpFile` deleted.
- `src/adapters/tools/mcp/resolve-refs.ts` (new): `resolveMcpRefs(server: McpServerSpec, lookup: (name: string) => string): McpServerSpec` — replaces every `${NAME}` in `env` / `headers` values with `lookup(NAME)`; returns a new object.
- Deleted: `src/adapters/tools/mcp/mcp-config.ts`, `mcp-config.test.ts`, `mcpPromptTag` (and its tests). `index.ts` exports updated.
- `src/entrypoints/worker/pack-tools.ts` (new):
  ```ts
  export interface PackToolsDeps {
    lookup: (name: string) => string;
    connect: (servers: readonly McpServerSpec[]) => Promise<WorkerToolCatalog & { close(): Promise<void> }>;
    logger: WorkerLogger;
  }
  export interface PackTools {
    readonly byPack: ReadonlyMap<string, WorkerToolCatalog>;
    close(): Promise<void>;
  }
  export function openPackTools(catalog: HarnessCatalog, engine: string, deps: PackToolsDeps): Promise<PackTools>;
  ```
  For each `catalog.routed()` pack with `packSupportsEngine(pack, engine)` and `pack.mcp.length > 0`, sorted by name: resolve refs (a `lookup` error becomes `HarnessError('pack "<pack>": mcp server "<server>": <message>')`), connect, log `mcp.tools` (info: `pack`, `count`, `tools`). On any failure close what is open and rethrow.
- `ExecuteDeps.tools?: WorkerToolCatalog` → `ExecuteDeps.tools?: ReadonlyMap<string, WorkerToolCatalog>`; `contextFor` sets `tools: deps.tools?.get(harness.name)`.
- `src/entrypoints/worker/main.ts`: after `assertHarnessFitsEngine`, `const packTools = await openPackTools(harness, llm.name, { lookup: (name) => secretFromEnv(name, env).read(), connect: connectMcpServers, logger });` pass `tools: packTools.byPack` to `executeCommand`; `await packTools.close();` right after `await llm.close?.();`.
- `src/config/worker.ts`: `mcpConfigPath` removed; `MIRA_MCP_CONFIG` set → `WorkerConfigError('MIRA_MCP_CONFIG was removed; declare MCP servers in a harness pack (docs/03-reference/harness.md)')`, checked in `forbidRemovedEnv` after the existing entries.

### Log events

| Event | Level | Fields |
| --- | --- | --- |
| `mcp.tools` | info | `pack`, `count`, `tools` (function names) |

## Out of scope

- Passing worker MCP servers into CLI or SDK agents (they configure their own in `home/`).
- Agent mode for `describe` / `reply` (they are single calls already).
- Streaming agent progress, agent token usage for CLIs.
- Sandboxing agent commands beyond what Phase 4 gives (clean HOME, env allowlist). The agent can still run commands in the checkout; the docs say so.

## Acceptance

- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` exit 0.
- A test proves an agent-mode review makes exactly one model call whose user message contains no `# Unified diff` and contains the base SHA.
- A test proves `review.mode: agent` on an engine without `workspace` stops startup with the exact message.
- A test proves a pack with `mcp` gives its commands a tool catalog and a pack without `mcp` gives none.
- `rg -n "MIRA_MCP_CONFIG|openMcpFile|loadMcpServers|mcpPromptTag" src` → only the removed-env message in `src/config/worker.ts` and its test.
- The decision record was removed when the ADR log was cleared on 2026-12-19.

## Plans

- [x] [06-01](./06-01-PLAN.md) — `review.mode`, agent files, `{{mr.base_sha}}`, capability check, agent path in the review handler
- [x] [06-02](./06-02-PLAN.md) — `mcp` in packs, reference resolution, worker MCP wiring, `MIRA_MCP_CONFIG` removed
- [x] [06-03](./06-03-PLAN.md) — docs, Claude Code example in agent mode, memory bank
