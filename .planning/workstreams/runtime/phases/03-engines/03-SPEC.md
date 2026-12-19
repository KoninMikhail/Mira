# Phase 3 spec: engine registry and pack params

**Requirements:** ENG-01 … ENG-04. **Depends on:** Phase 2 done.

## Goal

`WORKER_ENGINE` picks the engine through one factory map. A pack may say which engines it supports (`engines`) and pass engine options (`params`). The DeepSeek code path in the OpenAI runner becomes a built-in `deepseek` pack.

## Decisions taken in this spec

1. **Engine name = `LlmRunner.name`.** `openai`, `anthropic`, `cursor`, `opencode` (and `cli` in Phase 4). No second naming scheme.
2. **`engines` absent means "any engine".** A pack that lists engines is skipped by workers running other engines.
3. **`params` is engine-specific and opaque to the harness module.** The harness only checks that it is a mapping, merges it along `extends` (shallow, child wins; a `null` value removes the key), and includes it in the revision. The engine validates it through `LlmRunner.validateParams`. An engine without `validateParams` accepts no params.
4. **Startup checks only the packs commands can reach on this worker:** the default pack plus every pack named in `harness.yml` `models`. A base pack used only through `extends` is not checked on its own.
5. **The default pack must support the worker's engine.** Otherwise the worker refuses to start; a mismatch for a model-specific pack is a per-command `invalid-command`.
6. **OpenAI and Anthropic** spread `params` into the request body. Keys the runner sets itself are reserved and rejected at startup.
7. **The DeepSeek model allowlist is gone.** `WORKER_MODELS` is the allowlist. `finish_reason: length` is always `truncated`, for every model.

## Interfaces

### Port `src/worker/ports/harness.ts` (additions)

```ts
export interface HarnessPack {
  // existing fields …
  /** Engines this pack supports; absent means any engine. */
  engines?: readonly string[];
  /** Engine options from pack.yml `params`, merged along `extends`; `{}` when none. */
  params: Readonly<Record<string, unknown>>;
}

export interface HarnessCatalog {
  // existing members …
  /** The default pack plus packs named in harness.yml models, unique, sorted by name. */
  routed(): readonly HarnessPack[];
}
```

### Port `src/worker/ports/llm.ts` (additions)

```ts
export interface LlmTask {
  // existing fields …
  /** Engine options from the harness pack. Absent when the pack sets none. */
  params?: Readonly<Record<string, unknown>>;
}

export interface LlmRunner {
  // existing members …
  /** Returns a problem description, or undefined when the params are usable. Absent: the engine takes no params. */
  validateParams?(params: Readonly<Record<string, unknown>>): string | undefined;
}
```

### Harness format additions (`pack.yml`)

| Key | Type | Rule | Error (after `harness: pack "<name>": `) |
| --- | --- | --- | --- |
| `engines` | list of strings | non-empty; each matches `^[a-z][a-z0-9-]{0,31}$`; duplicates dropped | `engines must be a non-empty list of engine names` / `engines: <JSON of item> is not an engine name` |
| `params` | mapping | any YAML values | `params must be a mapping` |

Inheritance: `engines` — the nearest pack in the chain that sets it wins. `params` — `Object.assign` from root to child, then keys whose value is `null` are dropped.

Revision: `packRevision` adds `engines: content.engines ?? null` and `params: content.params` to the hashed JSON. Key order inside `params` matters (it is hashed as written).

### Pure module additions `src/worker/harness/`

| File | Contents |
| --- | --- |
| `defaults.ts` | `ENGINE_NAME_PATTERN = /^[a-z][a-z0-9-]{0,31}$/` |
| `manifest.ts` | `PackConfig` gets `engines?: string[]` and `params?: Record<string, unknown>`; `PACK_KEYS` adds both |
| `revision.ts` | `PackContent` gets `engines: readonly string[] \| undefined` and `params: Readonly<Record<string, unknown>>` |
| `build-catalog.ts` | merges `engines`/`params`; catalog gets `routed()` |
| `check-engine.ts` (new) | `EngineInfo`, `packSupportsEngine`, `assertHarnessFitsEngine` (below) |

```ts
export interface EngineInfo {
  readonly name: string;
  validateParams?(params: Readonly<Record<string, unknown>>): string | undefined;
}
export function packSupportsEngine(pack: HarnessPack, engine: string): boolean;
/** Throws HarnessError. */
export function assertHarnessFitsEngine(catalog: HarnessCatalog, engine: EngineInfo): void;
```

`assertHarnessFitsEngine` errors (all prefixed `harness: ` by `HarnessError`):

| Case | Message |
| --- | --- |
| default pack does not support the engine | `default pack "<name>" does not support engine "<engine>"` |
| a routed pack supporting the engine has params, engine has no `validateParams` | `pack "<name>": params are set, but engine "<engine>" takes none` |
| `validateParams` returns a problem | `pack "<name>": params: <problem>` |

### Runtime

`blockedFailure` in `src/worker/runtime/execute.ts`, after the model allowlist check: when `!packSupportsEngine(deps.harness.forModel(command.model), deps.llm.name)` → `wireFailure('invalid-command', 'model', `harness pack "<pack>" does not support engine "<engine>"`)`.

Handlers (`handle-review.ts` `reviewUnit`, `assistant-prompt.ts`): after building `task`, `if (Object.keys(ctx.harness.params).length > 0) task.params = ctx.harness.params;`.

`src/entrypoints/worker/main.ts`: right after the harness is loaded and `llm` exists, `assertHarnessFitsEngine(harness, llm);`. The `harness.loaded` log gets a field `engine: llm.name`.

### Worker config `src/config/worker.ts`

- `WorkerProvider` → `WorkerEngine = 'openai' | 'anthropic' | 'cursor' | 'opencode'`; `WorkerConfig.provider` → `engine`; `openAiProfile` removed.
- Errors (checked in this order, before `WORKER_ENGINE` is read):
  - `WORKER_PROVIDER` set → `WORKER_PROVIDER was renamed to WORKER_ENGINE`
  - `WORKER_OPENAI_PROFILE` set → `WORKER_OPENAI_PROFILE was removed; set request params in a harness pack (docs/03-reference/harness.md)`
- `WORKER_ENGINE is required`; `WORKER_ENGINE must be one of openai, anthropic, cursor, opencode`.
- Messages `… for provider openai|opencode` become `… for engine openai|opencode`.

### Engine factory map `src/entrypoints/worker/providers.ts`

```ts
type EngineFactory = (config: WorkerConfig, env: NodeJS.ProcessEnv | undefined) => LlmRunner;
export const ENGINE_FACTORIES: Readonly<Record<WorkerEngine, EngineFactory>> = { openai, anthropic, cursor, opencode };
export function createLlmRunner(config: WorkerConfig, env?: NodeJS.ProcessEnv): LlmRunner {
  return ENGINE_FACTORIES[config.engine](config, env);
}
```

### OpenAI runner

- Delete `OpenAiProfile`, `profile` option, `DEEPSEEK_MODELS`, `DEEPSEEK_MAX_TOKENS`, `assertSupportedModel`, `profileExtras`.
- `assertNotTruncated(completion)` always throws `truncated` on `finish_reason: 'length'`.
- Body: `{ ...(task.params ?? {}), model, messages }`, then `response_format` and `tools` as today.
- `validateParams`: reserved keys `model`, `messages`, `tools`, `response_format`, `stream` → `"<key>" is set by the worker`. First reserved key in that order wins.

### Anthropic runner

- Body: `{ max_tokens: ANTHROPIC_MAX_TOKENS, ...(task.params ?? {}), model, messages }`, then `system`, `output_config`, `tools` as today.
- `validateParams`: reserved `model`, `messages`, `system`, `tools`, `output_config`, `stream` → `"<key>" is set by the worker`.

### Built-in harness

- `harness/deepseek/pack.yml`:
  ```yaml
  extends: default
  engines: [openai]
  params:
    thinking:
      type: enabled
    reasoning_effort: high
    max_tokens: 65536
  ```
- `harness/harness.yml` `models`: `deepseek-flash` → `deepseek`, `deepseek-v4-pro` → `deepseek`.

### Deploy

`WORKER_PROVIDER` → `WORKER_ENGINE` and `WORKER_OPENAI_PROFILE` lines deleted in `deploy/docker-compose.dev.yml`, `deploy/docker-compose.prod.yml`, `scripts/app/gen-secrets.sh`.

## Out of scope

- The `cli` engine (Phase 4). Docs (Phase 5).

## Acceptance

- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` exit 0.
- `rg -n "WORKER_PROVIDER|WORKER_OPENAI_PROFILE|openAiProfile|DEEPSEEK_" src deploy scripts` → only the two error messages in `src/config/worker.ts` and their tests.
- A unit test proves `params: { temperature: 0.1 }` reaches the OpenAI request body.
- A unit test proves a pack with params fails `assertHarnessFitsEngine` for an engine without `validateParams`.
- A unit test proves a command routed to an `engines: [anthropic]` pack on an `openai` runner returns `invalid-command` / `model` without calling the runner.

## Plans

- [x] [03-01](./03-01-PLAN.md) — pack `engines` and `params`, `routed()`, engine checks at startup and per command, `LlmTask.params`
- [x] [03-02](./03-02-PLAN.md) — `WORKER_ENGINE` and the factory map, params in the OpenAI and Anthropic runners, the `deepseek` pack, deploy env
