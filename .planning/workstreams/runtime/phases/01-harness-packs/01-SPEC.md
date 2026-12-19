# Phase 1 spec: harness packs in the worker

**Requirements:** HAR-01 … HAR-06, HAR-07 (worker part), DOC-01 · **Depends on:** core v1.1 merged · **Changes live behavior:** yes — the review and assistant prompts lose the stack-profile section; `WORKER_PROMPTS_DIR` and `MIRA_PROFILES_DIR` on the worker stop it at startup.

**How to execute:** read [PLAN-CONVENTIONS.md](../../../worker/PLAN-CONVENTIONS.md) once. For this phase, the **Interfaces** section below replaces `INTERFACES.md`: names, signatures, file paths, error texts, log events, and env names are exact. If a plan and this spec disagree, this spec wins. If something is not covered, stop and ask.

## Goal

The worker picks a harness pack by model id and takes from it the system strings, the prompt templates, the review chunk budget, the review attempt count, and the repository-rules byte limit. Packs live in one directory (`MIRA_HARNESS_DIR`, default the built-in `harness/`). The wire contract does not change in this phase: the worker stops reading `command.policy.contextBudget` and `command.policy.profile`, and puts the pack revision into the existing `promptRevision` field.

## Decisions taken in this spec

- **Pure resolution, thin reader, composition in the entrypoint.** `src/adapters/harness/fs/` reads the directory and parses YAML into a `RawHarness` (plain data). `src/worker/harness/` turns a `RawHarness` into a `HarnessCatalog`; it imports no `node:fs` and no `yaml`. `src/entrypoints/worker/providers.ts` calls one, then the other. Reason: the layer lint (`scripts/lint/oxlint-plugin.mjs`) forbids adapters to import `src/worker/*`; both sides may import `src/worker/ports/`, so `HarnessError`, `RawHarness`, and `RawPack` live in the port. `src/adapters/harness` is registered as a worker adapter in the lint plugin (it replaces `prompts` in the list).
- **Lint style.** `curly: multi` is on: a single-statement `if`/`for` body has no braces; a multi-statement body has braces. Code in the plans follows it.
- **Strict parsing.** Unknown keys are errors. Every error is a `HarnessError` whose message starts with `harness: `.
- **First match wins.** `harness.yml` `models` is an ordered list. `*` matches any run of characters (also empty); everything else is literal; the whole id must match; case-sensitive. No match → `default`.
- **Inheritance.** `extends` names one parent pack. Settings: start from the built-in defaults, apply ancestors from the root of the chain down to the pack itself, key by key. Files: the pack's own file, else the nearest ancestor's. After inheritance every pack must have all six files, non-empty after `trim()`. A pack that nobody uses is still validated.
- **Revision.** `<name>@<sha8>`, where `sha8` is the first 8 hex chars of SHA-256 over a fixed JSON form of the resolved files and settings (see `revision.ts`). Two packs with identical content still differ by name.
- **System strings are trimmed** (`.trim()`) before they go into the system message, so the trailing newline of a Markdown file does not change the request. Prompt templates are used as read.
- **Repository rules limit.** `RepoWorkspace.readRules(maxBytes)` takes the limit from the pack. `0` returns `''`.
- **Removed worker env.** `WORKER_PROMPTS_DIR` or `MIRA_PROFILES_DIR` set (non-empty) on the worker throws `WorkerConfigError`. Core still uses `MIRA_PROFILES_DIR` until Phase 2; the core env is a different process.
- **`prompts/` and `profiles/` stay in the repository until Phase 2** because the core image and core `main.ts` still read them. Only the worker stops using them.
- **Built-in harness = today's behavior.** The default pack's system files are the four strings from `src/worker/shared/system-prompts.ts`, byte for byte, plus a trailing newline. The prompt files are copies of `prompts/review.v1.md` and `prompts/assistant.v1.md` with the stack-profile section replaced (exact text in plan 01-01).

## Interfaces

### Port `src/worker/ports/harness.ts` (new; replaces `src/worker/ports/prompts.ts`)

```ts
/**
 * Harness pack: everything model-specific the worker needs to run a command.
 * Packs are loaded from MIRA_HARNESS_DIR at startup.
 */
import type { ContextBudgetEstimate } from '../../contracts/worker/index.ts';

export const HARNESS_FILES = [
  'system/review.md',
  'system/review-tools.md',
  'system/assistant.md',
  'system/assistant-tools.md',
  'prompts/review.md',
  'prompts/assistant.md',
] as const;

export type HarnessFile = (typeof HARNESS_FILES)[number];

export interface ReviewSettings {
  maxChunkTokens: number;
  estimate: ContextBudgetEstimate;
  attempts: number;
}

export interface RepoRulesSettings {
  /** 0 turns the repository rules tail off. */
  maxBytes: number;
}

export interface HarnessPack {
  readonly name: string;
  /** `<name>@<sha8>`; changes whenever a file or a setting of the resolved pack changes. */
  readonly revision: string;
  readonly files: Readonly<Record<HarnessFile, string>>;
  readonly review: Readonly<ReviewSettings>;
  readonly repoRules: Readonly<RepoRulesSettings>;
}

export interface HarnessCatalog {
  readonly defaultPack: string;
  /** Pack of the first `models` rule that matches, else the default pack. */
  forModel(model: string): HarnessPack;
  /** Every pack, sorted by name. */
  packs(): readonly HarnessPack[];
}

/** One pack directory as read from disk, before validation. */
export interface RawPack {
  /** Parsed `pack.yml`; `undefined` when the file is absent; `null` for an empty file. */
  config: unknown;
  /** Files present in this pack's own directory (not inherited). */
  files: Partial<Record<HarnessFile, string>>;
}

/** A harness directory as read from disk, before validation. */
export interface RawHarness {
  /** Parsed `harness.yml`. */
  manifest: unknown;
  /** Key = pack directory name. */
  packs: Readonly<Record<string, RawPack>>;
}

/** Invalid harness. The message always starts with `harness: `. */
export class HarnessError extends Error {
  constructor(message: string) {
    super(`harness: ${message}`);
    this.name = 'HarnessError';
  }
}
```

`src/worker/ports/index.ts`: replace `export type * from './prompts.ts';` with `export * from './harness.ts';` (value export, because of `HARNESS_FILES` and `HarnessError`).

### Pure module `src/worker/harness/`

| File | Exports |
| --- | --- |
| `defaults.ts` | `DEFAULT_REVIEW_SETTINGS: Readonly<ReviewSettings>` = `{ maxChunkTokens: 60_000, estimate: 'bytes', attempts: 2 }`; `DEFAULT_REPO_RULES: Readonly<RepoRulesSettings>` = `{ maxBytes: 49_152 }`; `MAX_EXTENDS_DEPTH = 8`; `PACK_NAME_PATTERN = /^[a-z0-9][a-z0-9._-]{0,62}$/`; `MAX_CHUNK_TOKENS = 10_000_000`; `MAX_ATTEMPTS = 5`; `MAX_RULES_BYTES = 1_048_576` |
| `manifest.ts` | `interface ModelRule`, `interface HarnessManifest`, `interface PackConfig`, `parseHarnessManifest(value: unknown): HarnessManifest`, `parsePackConfig(packName: string, value: unknown): PackConfig` |
| `match.ts` | `matchesModel(pattern: string, model: string): boolean` |
| `revision.ts` | `interface PackContent`, `packRevision(name: string, content: PackContent): string` |
| `build-catalog.ts` | `buildHarnessCatalog(raw: RawHarness): HarnessCatalog` |
| `index.ts` | re-exports everything above |

```ts
// manifest.ts
export interface ModelRule {
  match: string;
  pack: string;
}

export interface HarnessManifest {
  version: 1;
  defaultPack: string;
  models: ModelRule[];
}

export interface PackConfig {
  extends?: string;
  review?: Partial<ReviewSettings>;
  repoRules?: Partial<RepoRulesSettings>;
}

// revision.ts
export interface PackContent {
  files: Readonly<Record<HarnessFile, string>>;
  review: Readonly<ReviewSettings>;
  repoRules: Readonly<RepoRulesSettings>;
}
```

`packRevision`: `createHash('sha256')` over `JSON.stringify({ files: HARNESS_FILES.map((file) => [file, content.files[file]]), review: [content.review.maxChunkTokens, content.review.estimate, content.review.attempts], repoRules: [content.repoRules.maxBytes] })`, UTF-8, hex, first 8 chars → `` `${name}@${sha8}` ``.

### Harness file format (version 1)

`harness.yml` (required, at the harness root):

| Key | Type | Rule |
| --- | --- | --- |
| `version` | integer | required, must be `1` |
| `default` | string | required, an existing pack name |
| `models` | list of `{ match: string, pack: string }` | optional, default `[]`; each `pack` must exist |

`<pack>/pack.yml` (optional; absent or empty = `{}`):

| Key | Type | Rule |
| --- | --- | --- |
| `extends` | string | optional, an existing pack name |
| `review.maxChunkTokens` | integer | 1 … 10 000 000 |
| `review.estimate` | string | `bytes` or `tokenizer` |
| `review.attempts` | integer | 1 … 5 |
| `repoRules.maxBytes` | integer | 0 … 1 048 576 |

Pack files (each may come from the pack or an ancestor): `system/review.md`, `system/review-tools.md`, `system/assistant.md`, `system/assistant-tools.md`, `prompts/review.md`, `prompts/assistant.md`. Placeholders in the prompt templates are unchanged (`{{mr.title}}`, `{{ci.status}}`, …) except that `{{profile_guidance}}` no longer exists (an unknown placeholder renders as an empty string, as today).

A pack is any subdirectory of the harness root whose name does not start with `.`.

### Error texts

All are thrown as `new HarnessError(<text>)`, so the final message is `harness: <text>`. `<i>` is the zero-based index; `<name>` is the pack name; `<key>` the offending key.

| Where | Condition | Text |
| --- | --- | --- |
| manifest | not a mapping (`null`, array, scalar) | `harness.yml must be a mapping` |
| manifest | unknown key | `harness.yml: unknown key "<key>"` |
| manifest | `version` ≠ `1` (missing included) | `harness.yml: version must be 1` |
| manifest | `default` missing, not a string, or empty | `harness.yml: default must be a pack name` |
| manifest | `models` present and not a list | `harness.yml: models must be a list` |
| manifest | rule not a mapping, or `match`/`pack` not a non-empty string | `harness.yml: models[<i>] needs string match and pack` |
| manifest | rule has another key | `harness.yml: models[<i>]: unknown key "<key>"` |
| pack | `pack.yml` not a mapping (and not `undefined`/`null`) | `pack "<name>": pack.yml must be a mapping` |
| pack | unknown top-level key | `pack "<name>": unknown key "<key>"` |
| pack | unknown key in `review` / `repoRules` | `pack "<name>": unknown key "review.<key>"` / `pack "<name>": unknown key "repoRules.<key>"` |
| pack | `extends` not a non-empty string | `pack "<name>": extends must be a pack name` |
| pack | `review` not a mapping | `pack "<name>": review must be a mapping` |
| pack | `repoRules` not a mapping | `pack "<name>": repoRules must be a mapping` |
| pack | bad `maxChunkTokens` | `pack "<name>": review.maxChunkTokens must be an integer from 1 to 10000000` |
| pack | bad `estimate` | `pack "<name>": review.estimate must be bytes or tokenizer` |
| pack | bad `attempts` | `pack "<name>": review.attempts must be an integer from 1 to 5` |
| pack | bad `maxBytes` | `pack "<name>": repoRules.maxBytes must be an integer from 0 to 1048576` |
| build | pack name fails `PACK_NAME_PATTERN` | `pack "<name>": name must match ^[a-z0-9][a-z0-9._-]{0,62}$` |
| build | `default` names a missing pack | `harness.yml: default pack "<name>" does not exist` |
| build | rule names a missing pack | `harness.yml: models[<i>] points to missing pack "<name>"` |
| build | `extends` names a missing pack | `pack "<name>": extends missing pack "<parent>"` |
| build | cycle | `pack "<name>": extends cycle <a> -> <b> -> <a>` (the chain from `<name>` until the first repeated name, joined with ` -> `) |
| build | more than 8 `extends` hops | `pack "<name>": extends chain is deeper than 8` |
| build | a file missing after inheritance | `pack "<name>": missing <file> (not in the pack or its parents)` |
| build | a file empty after `trim()` | `pack "<name>": <file> is empty` |
| loader | `harness.yml` absent | `harness.yml not found in <dir>` |
| loader | YAML syntax error in `harness.yml` | `harness.yml: <yaml error message>` |
| loader | YAML syntax error in `pack.yml` | `pack "<name>": pack.yml: <yaml error message>` |

"Integer" means `typeof v === 'number' && Number.isInteger(v)`.

### Reader `src/adapters/harness/fs/`

| File | Exports |
| --- | --- |
| `read-harness-tree.ts` | `readHarnessTree(dir: string): Promise<RawHarness>` |
| `index.ts` | `export { readHarnessTree } from './read-harness-tree.ts';` |

Behavior: read `<dir>/harness.yml`; list subdirectories of `<dir>` (`readdir(dir, { withFileTypes: true })`, keep `isDirectory()`, skip names starting with `.`); for each pack read optional `pack.yml` and each of `HARNESS_FILES` (path segments split on `/`); a missing file (`ENOENT`) is simply absent; any other read error is rethrown. It validates nothing beyond YAML syntax.

Lint plugin: in `layerOf` of `scripts/lint/oxlint-plugin.mjs`, the list `['llm', 'workspace', 'prompts']` becomes `['llm', 'workspace', 'harness']`.

### Worker runtime changes

| Symbol | Before | After |
| --- | --- | --- |
| `HandlerContext.prompts: PromptCatalog` (`src/worker/runtime/handler.ts`) | | `harness: HarnessPack` |
| `ExecuteDeps.prompts: PromptCatalog` (`src/worker/runtime/execute.ts`) | | `harness: HarnessCatalog` |
| `contextFor` (in `execute.ts`) | `prompts: deps.prompts` | `harness: deps.harness.forModel(command.model)` (`forModel` is pure and cheap; no extra parameter, because `max-params` is 6 and `runWithinDeadline` already has 6) |
| `RepoWorkspace.readRules()` (`src/worker/ports/workspace.ts`) | | `readRules(maxBytes: number): Promise<string>` |
| `readRepoRules(dir)` (`src/adapters/workspace/git/repo-rules.ts`) | budget `RULES_BUDGET` | `readRepoRules(dir: string, maxBytes: number)`; `maxBytes <= 0` → `''`; `RULES_BUDGET` deleted |
| `mrValues(mr, ignoredGlobs, profileGuidance)` | | `mrValues(mr, ignoredGlobs)`; no `profile_guidance` key |
| `renderReviewPrompt(template, unit, ignoredGlobs, profileGuidance)` | | `renderReviewPrompt(template, unit, ignoredGlobs)` |
| `renderAssistantPrompt(template, view, input, ignoredGlobs, profileGuidance)` | | `renderAssistantPrompt(template, view, input, ignoredGlobs)` |
| `NO_PROFILE_GUIDANCE`, `guidanceRevision` (`render-template.ts`) | | deleted |
| `REVIEW_ATTEMPTS` (`handle-review.ts`) | constant 2 | deleted; the loop uses `ctx.harness.review.attempts` |
| `src/worker/shared/system-prompts.ts` | 4 constants | deleted |
| `src/worker/ports/prompts.ts`, `src/adapters/prompts/` | | deleted |
| `FakePromptCatalog` (`src/worker/testing/fakes.ts`) | | replaced by `TEST_HARNESS_FILES`, `testHarnessPack()`, `FakeHarnessCatalog` (below) |

Handler mapping (review and assistant):

| Today | From the pack |
| --- | --- |
| `REVIEW_SYSTEM` / `REVIEW_SYSTEM_TOOLS` | `ctx.harness.files['system/review.md'].trim()` / `['system/review-tools.md'].trim()` |
| `ASSISTANT_SYSTEM` / `ASSISTANT_SYSTEM_TOOLS` | `['system/assistant.md'].trim()` / `['system/assistant-tools.md'].trim()` |
| `ctx.prompts.template('review').body` | `ctx.harness.files['prompts/review.md']` |
| `ctx.prompts.template('assistant').body` | `ctx.harness.files['prompts/assistant.md']` |
| `command.policy.contextBudget` | `{ maxChunkTokens: ctx.harness.review.maxChunkTokens, estimate: ctx.harness.review.estimate }` |
| `REVIEW_ATTEMPTS` | `ctx.harness.review.attempts` |
| `workspace.readRules()` | `workspace.readRules(ctx.harness.repoRules.maxBytes)` |
| `promptRevision` (`guidanceRevision(...)`) | `ctx.harness.revision` |

Test helpers in `src/worker/testing/fakes.ts`:

```ts
export const TEST_HARNESS_FILES: Readonly<Record<HarnessFile, string>> = {
  'system/review.md': 'review system',
  'system/review-tools.md': 'review system with tools',
  'system/assistant.md': 'assistant system',
  'system/assistant-tools.md': 'assistant system with tools',
  'prompts/review.md': '{{mr.title}} review template',
  'prompts/assistant.md': '{{mr.title}} assistant template',
};

export interface TestHarnessPackOverrides {
  name?: string;
  revision?: string;
  files?: Partial<Record<HarnessFile, string>>;
  review?: Partial<ReviewSettings>;
  repoRules?: Partial<RepoRulesSettings>;
}

/** Defaults: name `test`, revision `test@00000000`, DEFAULT_REVIEW_SETTINGS, DEFAULT_REPO_RULES. */
export function testHarnessPack(overrides?: TestHarnessPackOverrides): HarnessPack;

export class FakeHarnessCatalog implements HarnessCatalog {
  readonly defaultPack: string;
  constructor(pack?: HarnessPack, byModel?: Readonly<Record<string, HarnessPack>>);
  forModel(model: string): HarnessPack; // byModel[model] ?? pack
  packs(): readonly HarnessPack[];      // [pack, ...Object.values(byModel)] sorted by name
}
```

`FakeWorkspace.readRules(maxBytes: number)` keeps its current return value and stores the argument in a public field `lastRulesMaxBytes: number | undefined`.

### Worker config `src/config/worker.ts`

- `WorkerConfig`: remove `promptsDir` and `profilesDir`; add `harnessDir: string` = `path.resolve(trimmed(env, 'MIRA_HARNESS_DIR') ?? 'harness')`.
- `loadWorkerConfig` throws `WorkerConfigError('WORKER_PROMPTS_DIR was removed; mount a harness and set MIRA_HARNESS_DIR (docs/03-reference/harness.md)')` when `WORKER_PROMPTS_DIR` is set and non-empty after trim, and `WorkerConfigError('MIRA_PROFILES_DIR was removed from the worker; put stack advice into a harness pack prompt (docs/03-reference/harness.md)')` for `MIRA_PROFILES_DIR`. Check order: right after `forbidForeignEnv(env)`, `WORKER_PROMPTS_DIR` first.

### Wiring `src/entrypoints/worker/`

- `providers.ts`: delete `createPromptCatalog`; add
  ```ts
  export async function createHarnessCatalog(config: WorkerConfig): Promise<HarnessCatalog> {
    return buildHarnessCatalog(await readHarnessTree(config.harnessDir));
  }
  ```
  importing `buildHarnessCatalog` from `../../worker/harness/index.ts` and `readHarnessTree` from `../../adapters/harness/fs/index.ts`; remove the `loadProfiles` and `loadFsPromptCatalog` imports.
- `main.ts`: `const harness = await createHarnessCatalog(config);` in place of `prompts`; pass `harness` to `executeCommand` deps; log once after loading:
  `logger.info('harness.loaded', { dir: config.harnessDir, default: harness.defaultPack, packs: harness.packs().map((pack) => pack.revision), models: Object.fromEntries(config.allowedModels.map((model) => [model, harness.forModel(model).name])) })`.

### Log events

| Event | Level | Fields |
| --- | --- | --- |
| `harness.loaded` | info | `dir`, `default`, `packs` (list of revisions), `models` (allowed model → pack name; `{}` when `WORKER_MODELS` is empty) |

### Built-in harness tree (repository root)

```
harness/
  harness.yml
  default/
    pack.yml
    system/review.md
    system/review-tools.md
    system/assistant.md
    system/assistant-tools.md
    prompts/review.md
    prompts/assistant.md
```

## File list

Added: `src/worker/ports/harness.ts`; `src/worker/harness/{defaults,manifest,match,revision,build-catalog,index}.ts` with tests `manifest.test.ts`, `match.test.ts`, `revision.test.ts`, `build-catalog.test.ts`; `src/adapters/harness/fs/{read-harness-tree,index}.ts` with `read-harness-tree.test.ts`; `src/entrypoints/worker/builtin-harness.test.ts`; `harness/**` (8 files); `.

Edited (01-01 also): `scripts/lint/oxlint-plugin.mjs` and, if it names `adapters/prompts`, `scripts/lint/layer-boundaries.test.mjs`.

Edited: `src/worker/ports/index.ts`, `src/worker/ports/workspace.ts`, `src/worker/runtime/handler.ts`, `src/worker/runtime/execute.ts`, `src/worker/runtime/execute.test.ts`, `src/worker/handlers/review/{handle-review,prompt,index}.ts` and `handle-review.test.ts`, `src/worker/handlers/assistant-prompt.ts` and `assistant-prompt.test.ts`, `src/worker/shared/{render-template,index}.ts` and `render-template.test.ts`, `src/worker/testing/fakes.ts`, `src/adapters/workspace/git/{repo-rules,git-workspace,index}.ts` and their tests, `src/config/worker.ts` and `worker.test.ts`, `src/entrypoints/worker/{providers,main}.ts` and `providers.test.ts`, `src/entrypoints/parity/review-parity.test.ts`, `test/integration/worker-transport.test.ts`, `deploy/Dockerfile`, `deploy/Dockerfile.dev`, `deploy/docker-compose.dev.yml`, `.

Deleted: `src/worker/ports/prompts.ts`, `src/worker/shared/system-prompts.ts`, `src/adapters/prompts/` (whole directory).

## Out of scope

- Any change to `src/contracts/`, `src/core/`, the core image stage, or `prompts/` and `profiles/` (Phase 2).
- `params`, `engines`, `WORKER_ENGINE` (Phase 3). CLI engine (Phase 4). Reference docs and guides (Phase 5).
- Renaming the wire field `promptRevision` (Phase 2).

## Acceptance

- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` exit 0.
- `rg -n "node:fs|from 'yaml'" src/worker/harness` → no match.
- `rg -n "profile_guidance|PromptCatalog|system-prompts|RULES_BUDGET|REVIEW_ATTEMPTS|promptsDir|profilesDir" src/worker src/entrypoints/worker src/adapters src/config/worker.ts` → no match.
- `rg -n "profile_guidance" harness` → no match.
- The built-in harness loads in a unit test, and its default pack's four system files, trimmed, equal the four strings that `system-prompts.ts` had (the test hard-codes them).

## Plans

- [x] [01-01](./01-01-PLAN.md) — pure harness module, filesystem loader, built-in `harness/` tree
- [x] [01-02](./01-02-PLAN.md) — switch handlers, runtime, workspace rules, config, and wiring to packs; delete the prompt catalog
- [x] [01-03](./01-03-PLAN.md) — worker image and dev compose,
