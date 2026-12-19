---
name: refactor-to-conventions
description: >-
  Brings existing Mira code in line with the shared-helper, es-toolkit, type-fest, config, and
  module-layout conventions: replaces private copies of general helpers with imports from src/shared
  or es-toolkit, replaces hand-rolled utility types with type-fest, moves
  process.env reads into src/config/<area>.ts as a frozen <area>Config, empties index.ts down to
  re-exports, and splits files into one exported unit per file. Use on files a task already
  touches, or when the user asks for this refactor directly.
---

# Refactor to conventions

The rules are in [`conventions.md`](../../instructions/conventions.md). This skill is the
procedure for code written before them.

## Scope

- **Opportunistic (default):** only files the current task already changes. Do the refactor in a
  separate `refactor(<scope>): …` commit, before or after the task commit, never mixed into it.
- **Dedicated:** when the user asks for the refactor itself, work module by module, one commit
  per module, in the order of the workflow
  [`conventions-cleanup.md`](../../workflows/conventions-cleanup.md).
- Never sweep the whole repository as a side effect of another task.
- Behavior stays the same. If a refactor would change behavior (a default, an error message an
  operator may rely on), stop and report instead.

## Step 1: prerequisites (once, in this order)

Check whether each is done before relying on it. If a prerequisite is missing and the task does
not cover it, skip the parts that depend on it and note that in the report.

**1a. `shared` layer in the lint plugin** (`scripts/lint/oxlint-plugin.mjs`).
- `layerOf`: `if (root === 'shared') return 'shared';` so `src/shared` is no longer `other`.
- `FORBIDDEN.shared`: every other layer, so `shared` imports only itself.
- Bare imports from `shared`: only `node:*` and `es-toolkit` (a check like the `contracts` one).
- `contracts`, `worker`, `worker-ports` then may import `shared` because it is not in their sets.
- Tests in `scripts/lint/layer-boundaries.test.mjs`: allowed imports from each layer into
  `shared`, and `shared` importing `core` rejected.
- Update the `architecture.md` lint notes and record the decision with `create-adr`
  (the user approved the `shared` layer on 2026-12-18).

**1b. Config loading at import.**
- Start commands load `.env` with `node --env-file-if-exists=.env` (`package.json` `start`,
  `start:ts`; compose files if they rely on `.env`). Compare `parseEnvFile` with Node's parser
  for quoting and `#` handling before removing the in-code loading; `upsertEnvFile` for
  `PUT /admin/secrets` stays.
- `npm test` loads a committed `.env.test` with dummy valid values for every required variable.
- `ConfigError` moves to `src/config/errors.ts` so area files do not import the barrel.

**1c. Optional enforcement.** After the `process.env` deviations are gone, add a lint rule that
rejects `process.env` outside `src/config` and the allowed exceptions in `conventions.md`.

## Step 2: helpers to `shared`

For each touched file:

1. Find local general helpers: `function isPresent`, `errorMessage`, `isRecord`, small string or
   number utilities with no Mira terms.
2. If `src/shared/lib/<category>/` has it, delete the local copy and import from the category
   barrel. Compare the signatures first; a local copy with different semantics is a different
   function, so rename it locally instead of merging.
3. If `shared` lacks it, check `es-toolkit` (never `es-toolkit/compat`). When the function matches,
   including empty input and missing values, import it from `'es-toolkit'` at the use site. Do not
   add a one-to-one wrapper in `shared`. See conventions §4.
4. If neither has it and it is general: add `<kebab-name>.ts` plus a test there, export it from
   the category `index.ts`, then import it. Two or more copies in the repo justify the move even
   if this task touches one.
5. Layers the lint plugin still blocks (step 1a not done): leave the local copy. `src/contracts`
   still cannot import `es-toolkit`.

Known duplicates when this skill was written: `isPresent` (~70 files), `errorMessage` (~9),
`isRecord` (3), and the `isListed` / `trimmed` / `parseInteger` / `isHttpUrl` helpers in
`src/config/worker.ts`. Re-check with `rg "function isPresent" src` before relying on the list.

## Step 3: `process.env` to `src/config`

For each `process.env` read in a touched file outside the allowed exceptions:

1. Pick the area file `src/config/<area>.ts` (queue, store, publisher, api, i18n, …); create it in
   the shape from `conventions.md` if missing.
2. Move the raw read to the top as `const NAME = process.env['NAME'] ?? '';`, move the parsing into
   a `parse*` function there, and add the field to `<area>Config`. Keep the old default and
   validation exactly.
3. In the consumer, take the value as a parameter. Only the composition root imports
   `<area>Config` and passes it in.
4. Move or add tests for the `parse*` function in `src/config/<area>.test.ts`.
5. Update `docs/03-reference/environment.md` if the "where it is read" column changes.

Known deviations when this skill was written: about 24 reads in `src/entrypoints/main.ts`
(`MIRA_PUBLISHER`, `RABBIT_URL`, `DATABASE_URL`, `MIRA_STORE`, `MIRA_QUEUE_PREFIX`, `HEALTH_PORT`,
…), `MIRA_LOCALES_DIR` in `src/adapters/i18n/files.ts`, and the `process.env` defaults in
`src/adapters/llm/secret.ts`. The existing `loadConfig(env)` / `loadWorkerConfig(env)` functions
become `<area>Config` constants in the same pass, with their tests moved to `parse*`.

## Step 4: module layout

Rules: `conventions.md` §3. Per module, in this order:

1. **Empty the barrel.** Move every declaration from `index.ts` into a file named after it
   (types shared by several files into `types.ts`, constants into `constants.ts`). Leave only
   `export … from` lines in `index.ts`, with the same exported names, so no importer changes.
2. **Split multi-unit files.** Each exported function, class, or port interface gets its own
   kebab-case file next to the old one. Keep a tight family together (overloads, class plus its
   error, type plus its guard). An unexported helper goes with the only unit that uses it; a
   helper used by several new files gets its own file, or goes to `shared` (step 2).
3. **Split the tests the same way:** `x.test.ts` next to `x.ts`. Move test cases without editing
   their assertions; only import paths change.
4. **Fix imports inside the module** to point at the files directly, never at the module's own
   `index.ts`. Imports from other modules keep going through the barrel.
5. Delete the old file once it is empty. Do not leave a file that only re-exports its old
   contents; the barrel is the one public entry.

The public API of the module (what `index.ts` exports) stays exactly the same. If a split needs
a new export, a rename, or breaks an import cycle only by moving code to another module, stop and
report instead.

## Step 5: utility types

Rules: `conventions.md` §5. In each touched file, replace a hand-rolled generic utility type with
`import type` from `type-fest` when assignability matches (`PartialDeep`, `SetRequired`, `Except`,
`Tagged`, and the rest of the same kind). Leave TypeScript built-ins (`Pick`, `Omit`, `Partial`, …)
and domain types. `src/contracts` cannot import `type-fest`.

## Step 6: finish

Run `verify-change`. The commit is `refactor(<scope>): …` and its body lists what moved where
(`commit-messages`).
