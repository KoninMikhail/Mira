---
name: add-config-field
description: >-
  Adds a new environment variable (core or worker) or a new YAML policy field to Mira, with
  process.env read only in src/config, startup validation, defaults, tests, and docs kept in sync. Use when a change needs a new
  setting, a new env var, a new policy option, or changes the meaning or default of one.
---

# Add a config field

Config in Mira is typed and fails at startup: a bad value stops the process before it serves
anything. Every new setting follows that rule.

## 0. Pick the kind

| The setting… | Kind | Owner |
| --- | --- | --- |
| differs per deployment (URLs, tokens, ports, concurrency) | env var | core: `src/config/<area>.ts`; worker: `src/config/worker.ts` |
| differs per GitLab project (triggers, globs, strictness) | policy field | `src/config/policy-config.ts` + `src/core/policy/` |
| changes what the model is told or its budget | harness pack | `harness/<pack>/pack.yml` (not this skill) |

Stop-gate items (`autonomous-task`): a policy field the worker must receive changes the wire
contract (`src/contracts/worker/`); removing or renaming a field breaks operators' configs. Ask
first.

## 1. Env var

The target shape is in [`conventions.md`](../../instructions/conventions.md) §2: a raw
`const NAME = process.env['NAME'] ?? '';` at the top of `src/config/<area>.ts`, a `parse*`
helper in the middle, and the field in the frozen `export const <area>Config` at the end.

**Check the transition first.** Reading env at import misses values from a local `.env` until
`.env` is loaded by Node (`--env-file-if-exists` in `package.json` start scripts; step 1b of
`refactor-to-conventions`).
- Done → use the target shape.
- Not done → add the field to the existing loader in its current style (`loadConfig(env)` in
  `src/config/index.ts`, `loadWorkerConfig(env)` in `src/config/worker.ts`) and note in the report
  that it awaits the migration. Never add a `process.env` read outside `src/config` either way.

Both shapes:

- Parsing throws `ConfigError` (`WorkerConfigError` on the worker side) with the variable name
  and the allowed values, so a bad value fails at startup.
- Only the composition root reads the config and passes the value down as a parameter. Core,
  worker, and adapters never import `src/config`.
- General helpers (trimming, integer ranges, URL checks) come from `src/shared`; only helpers
  specific to this config stay in the config file.
- Core never reads `LLM_*` or `WORKER_*`.
- Worker variables: `WORKER_*`, or `MIRA_*` when core and worker share the meaning. A secret takes
  the `_FILE` variant (`requireSecret` pattern) so it can come from a file mount. Never relax
  `FORBIDDEN_WORKER_ENV`.
- A rotatable secret is read at runtime from `SecretRuntime`, not from the frozen config.

## 2. Policy field

1. Type: `src/core/policy/types.ts` (`ProjectPolicy`).
2. Default: `defaultProjectPolicy` in `src/core/policy/defaults.ts`.
3. Merge: `mergeProjectPolicy()` in `src/core/policy/merge.ts` overlays `projects.<path>` on
   `defaults`. Nested objects merge field-wise; say which in the docs.
4. Parse: `parsePartialProjectPolicy()` in `src/config/policy-config.ts` with
   `expectString` / `expectBoolean` / `expectStringArray` / an enum list. Errors go through
   `fail(path, message)` so the YAML path is in the message.
5. Serialize: `serializeProject()` in `src/adapters/operator/policy-harness.ts`. The operator MCP
   writes policy back to YAML and re-parses it, so a field missing here is silently dropped.
6. Use it in core through `resolvePolicy()`, never by reading YAML elsewhere.

## 3. Tests

| Kind | File | Cases |
| --- | --- | --- |
| env, target shape | `src/config/<area>.test.ts` | the `parse*` function: default for `''`, valid value, invalid value → error with the variable name, missing required |
| env, legacy loader | `src/config/config.test.ts`, `src/config/worker.test.ts` | the same cases through `loadConfig(env)` / `loadWorkerConfig(env)` |
| policy | `src/core/policy/policy.test.ts`, `src/adapters/operator/policy-harness.test.ts` | parse valid, reject invalid with path, default, merge defaults → project, operator round-trip |

Never mutate `process.env` in tests. A new required variable also needs a dummy value in
`.env.test` once that file exists.

## 4. Docs and samples

| Kind | Update |
| --- | --- |
| env var | `.env.example`; `docs/03-reference/environment.md` (table: purpose, default, where read); `deploy/docker-compose.*.yml` if prod or dev needs it |
| policy field | `docs/03-reference/policy-config.md`; `deploy/config.example.yml` |
| either | `.agents/instructions/tech-stack.md` → Environment, only if the var is common enough to list there |

## 5. Finish

Run `verify-change`, then commit as `feat(config): …` (or the owning scope) with the new
setting and its default in the body.
