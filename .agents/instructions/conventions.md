# Code conventions: shared helpers, config, module layout, es-toolkit, type-fest

Five rules every change follows. Existing code predates them; bring a file in line when a task
already touches it (skill [`refactor-to-conventions`](../skills/refactor-to-conventions/SKILL.md)).
A dedicated cleanup of whole modules follows the workflow
[`conventions-cleanup.md`](../workflows/conventions-cleanup.md).

## 1. General-purpose helpers live in `src/shared`

`src/shared` is its own layer. Every layer may import it, including `contracts`, `core`, and
`worker`. It imports nothing from `src/` outside itself; bare imports are limited to `node:*`
and `es-toolkit`.

```text
src/shared/lib/
  guards/      # type guards: isPresent, isRecord, …
  errors/      # error helpers: errorMessage, …
  filters/     # collection predicates and filters
  formatters/  # string, number, date formatting
    <kebab-name>.ts        # one helper (or a tight family) per file
    <kebab-name>.test.ts   # unit test next to it
    index.ts               # category barrel: re-exports every helper
```

- **Import from the category barrel**, relative and with `.ts`:
  `import { isPresent } from '../../shared/lib/guards/index.ts';`
- **What belongs there:** pure, domain-agnostic code with no I/O, no env, no state, and no Mira
  terms (MR, review, finding, policy, harness). If it is useful in two or more modules, it goes
  here. Domain helpers stay in their module.
- **Never keep a private copy** of a helper that exists in `shared` (a local
  `function isPresent`, `errorMessage`, `isRecord`). Import it.
- **Before writing a helper:** §4. `contracts` cannot import packages, so a helper it needs goes
  to `shared`.
- **New category:** only when none of the four fits. Add its `index.ts` and list it here.

**Lint:** `scripts/lint/oxlint-plugin.mjs` classifies `src/shared` as the `shared` layer
([ADR 001](../../docs/04-architecture/adr/001-shared-helper-layer.md)). Every layer may import it,
including `worker`, `worker/ports`, and `contracts`. `shared` may import only itself, `node:*`,
and `es-toolkit`. `contracts` still cannot import `es-toolkit` or `type-fest`; a helper it needs
lives in `shared`.

## 2. `process.env` is read only in `src/config`

The rest of the code gets settings as typed values. Only the composition roots
(`src/entrypoints/main.ts`, `src/entrypoints/worker/main.ts`) import `src/config` and pass
values into adapters and core through parameters. Core, worker, adapters, and contracts never
import `src/config` and never read `process.env`.

### Config file shape

One file per area: `src/config/<area>.ts` exports `<area>Config`. The example is the target
shape; `src/config/errors.ts` appears with step 1b of `refactor-to-conventions`. The worker side stays in
`src/config/worker.ts` (`workerConfig`); the lint plugin treats that file as its own layer.

```ts
// src/config/queue.ts
import { ConfigError } from './errors.ts';

const RABBIT_URL = process.env['RABBIT_URL'] ?? '';
const MIRA_QUEUE_PREFIX = process.env['MIRA_QUEUE_PREFIX'] ?? '';

const PREFIX_PATTERN = /^[a-z][a-z0-9_.-]*$/;

export function parseRabbitUrl(raw: string): string {
  const value = raw.trim();
  if (!value) throw new ConfigError('RABBIT_URL is required');
  return value;
}

export function parseQueuePrefix(raw: string): string {
  const value = raw.trim() || 'mira';
  if (!PREFIX_PATTERN.test(value)) {
    throw new ConfigError(`MIRA_QUEUE_PREFIX must match ${PREFIX_PATTERN.source}`);
  }
  return value;
}

export const queueConfig = Object.freeze({
  rabbitUrl: parseRabbitUrl(RABBIT_URL),
  prefix: parseQueuePrefix(MIRA_QUEUE_PREFIX),
});
```

- **Top of the file:** raw reads, one `const` per variable named after it, defaulting to `''`.
- **Middle:** only helpers for this config (`parse*`). Pure functions of raw strings; they throw
  `ConfigError` (`WorkerConfigError` on the worker side) with the variable name and the allowed
  values. General helpers come from `shared`.
- **End:** one frozen `export const <area>Config`. An invalid value throws at import, so the
  process fails at startup.
- A value only some roles need: export it parsed but optional, and let the composition root
  require it for that role.

### Consequences of reading at import

| Concern | Rule |
| --- | --- |
| `.env` for local runs | Loaded by Node before any module: `node --env-file-if-exists=.env …`. Environment variables already set win over the file. Never load it from code inside `main()`. |
| Tests | Test the exported `parse*` functions with plain strings. `npm test` loads a committed `.env.test` with dummy valid values so config modules import cleanly. Never mutate `process.env` in a test. |
| Rotating secrets | `<area>Config` holds the startup value only. `GITLAB_TOKEN` and other rotatable keys are read at runtime from `SecretRuntime`, never from the frozen config. |
| Worker secrets | `config/worker.ts` reads secrets at import; `scrubProcessEnv` then removes them. Nothing reads them from `process.env` after the scrub. |

### Allowed exceptions

`process.env` outside `src/config` only when the code is about the environment itself, not
about settings, with a comment saying why:

- `src/entrypoints/worker/`: building a child-process env and scrubbing `process.env`;
- tests of that env handling (`child-env.test.ts`);
- `scripts/` and `.cursor/hooks/` (tooling, not the app).

Anything else (`process.env['MIRA_PUBLISHER']` in `main.ts`, `MIRA_LOCALES_DIR` in an adapter) is
a deviation to move into `src/config`.

## 3. Module layout: `index.ts` only re-exports, one unit per file

```text
src/core/chatops/
  classify-note.ts         # export function classifyNote
  classify-note.test.ts    # its test, next to it
  parse-command.ts         # export function parseCommand
  parse-command.test.ts
  types.ts                 # types shared by several files of the module
  constants.ts             # constants shared by several files of the module
  index.ts                 # public API: re-exports only
```

- **`index.ts` contains only re-exports:** `export { x } from './x.ts';`,
  `export type { T } from './types.ts';`, `export * from './y.ts';`. No declarations, no logic,
  no constants, no local imports, no side effects. Code found in an `index.ts` moves to its own
  file, and the barrel re-exports the same names, so importers do not change.
- **One exported unit per file:** a function, a class, or a port interface with its own
  input/output types. The file is named after the unit in kebab-case (`classifyNote` →
  `classify-note.ts`); the test sits next to it (`classify-note.test.ts`).
- **Tight family:** parts that are never used apart may share a file: overloads, a class and its
  error class, a type and its type guard. Types used by several files go to `types.ts`, constants
  to `constants.ts`.
- **Private helpers** used by one unit only stay in its file, unexported. When a second file
  needs one, it gets its own file in the module, or goes to `src/shared` if it is general (§1).
- **Files of a module sit next to each other** in its folder. A sub-concern that grows several
  files gets a subfolder with its own re-export `index.ts`.
- **Imports:** inside a module, import the file directly (`./classify-note.ts`), never the
  module's own `index.ts` (that creates import cycles). From another module, import its
  `index.ts`.
- **Exceptions:** `src/config/<area>.ts` keeps its `parse*` helpers next to `<area>Config` (§2);
  the composition roots (`src/entrypoints/main.ts`, `src/entrypoints/worker/main.ts`) keep their
  wiring in one file.

The `index.ts` barrels have been emptied of own code. Files with several exported units are many;
find them with the audit in
[`conventions-cleanup.md`](../workflows/conventions-cleanup.md).

## 4. Use `es-toolkit` wherever it already does the job

`es-toolkit` is the utility library for generic array, object, function, and predicate helpers.
If it exports the behavior, import it. A local reimplementation of the same behavior is a deviation.

- **Import** named exports from `'es-toolkit'`. Never `es-toolkit/compat`.
- **Call it at the use site.** Do not wrap one function one-to-one in `src/shared` or in the module.
- **Order of lookup:** `src/shared/lib`, then `es-toolkit`, then a new helper. Write a helper only
  when neither covers the behavior, or the behavior is domain-specific (MR, review, finding,
  policy, harness).
- **Who may import it:** `core`, `worker`, `adapters`, `entrypoints`, `config`, `observability`,
  `shared`, tests, and `scripts/`. `src/contracts` may import only `node:*`. A generic helper
  contracts need goes to `shared`; until the lint plugin allows that import, the local copy stays (§1).
- **On touch:** in a file the task already edits, replace a hand-rolled equivalent (`uniq`,
  `uniqBy`, `groupBy`, `chunk`, `maxBy`, `sortBy`, `pick`, `omit`, `clamp`, `debounce`, `isNil`,
  `isPlainObject`, and the rest of the same kind) with the `es-toolkit` import when the results
  match, including empty input and missing values. Compare first.
- **Keep the local function** when the library would change behavior, and say why in a comment.
  Finding order uses `localeCompare` because `orderBy` compares strings by UTF-16 code units
  (`src/core/findings/order.ts`, and the worker copy). Review debounce, globs, diff partitioning,
  redaction, and policy merge stay hand-written ([`tech-stack.md`](tech-stack.md)); they are not
  the library helpers of the same name.
- **A domain name is not a utility.** `pickUnavailableReviewSummary` and `pickOne` stay. Do not
  replace them with `pick`.

## 5. Use `type-fest` wherever a utility type already exists

`type-fest` is the utility-type library. It is a devDependency, and the production image installs
with `npm ci --omit=dev`, so only types may be imported. `import type` is erased by `tsc` and by
Node's type stripping. A value import would be missing at runtime.

- **Import** with `import type { … } from 'type-fest'`. No value import. Do not re-export one type
  one-to-one from `src/shared` or from the module.
- **Built-ins stay built-ins.** `Pick`, `Omit`, `Partial`, `Required`, `Readonly`, `Record`,
  `Exclude`, `Extract`, `NonNullable`, `ReturnType`, `Parameters`, and `Awaited` are not replaced.
- **Use `type-fest`** when the type is recursive, conditional, or absent from TypeScript:
  `PartialDeep`, `RequiredDeep`, `ReadonlyDeep`, `WritableDeep`, `SetOptional`, `SetRequired`,
  `Except`, `Merge`, `MergeDeep`, `Tagged`, `Jsonify`, `Jsonifiable`, `LiteralUnion`, `Simplify`,
  `UnknownRecord`, and the rest of the same kind. A hand-rolled `DeepPartial` is `PartialDeep`.
  A brand or opaque type is `Tagged`. `{}` as "any object" is `UnknownRecord`.
- **Who may import it:** `core`, `worker`, `adapters`, `entrypoints`, `config`, `observability`,
  `shared`, tests, and `scripts/`. `src/contracts` may import only `node:*`, and that includes
  `import type`, so it cannot import `type-fest` until the lint rule allows it. Keep the local
  utility type there. Do not turn lint red to follow this section.
- **On touch:** in a file the task already edits, replace a hand-rolled utility type with the
  `type-fest` type when assignability matches, including optional keys, unions, and arrays.
  Compare first. `exactOptionalPropertyTypes` is on; keep it on.
- **Domain types stay.** `Finding`, `ReviewJob`, and other Mira shapes are not utility types.
