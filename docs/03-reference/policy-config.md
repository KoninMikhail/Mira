# Policy YAML

Policy file: env `MIRA_POLICY_CONFIG` → a path on disk (in Docker: `/etc/mira/config.yml`). Parser: `parsePolicyConfig()` / `loadPolicyConfigFile()` (`src/config/policy-config.ts`). Example: `deploy/config.example.yml`.

Secrets (tokens) are **not** in YAML — env only.

If `MIRA_POLICY_CONFIG` is unset: `defaults` from `defaultProjectPolicy`, `projects: {}`.

## Root YAML structure

| Key | Required | Type | Description |
| --- | --- | --- | --- |
| `defaults` | yes | object | Default policy for every project |
| `projects` | no | map | Per-project overrides (deep merge on top of `defaults`) |

A top-level `discovery` key is rejected: `config.discovery: removed; delete this key (projects connect through webhooks)`.

The parser accepts **snake_case** (primary) and **camelCase** (alternative) for nested project-policy keys.

---

## `defaults` / `projects.<path>`

Effective policy: `resolvePolicy(config, projectPath)` = `defaults` ⊕ `projects[projectPath]` (field-wise merge).

### `review_on`

**Type:** an array of strings **or** an object with boolean fields.

**Allowed triggers:** `open`, `ready`, `push`, `reopen`, `manual`

| Format | Example |
| --- | --- |
| array | `review_on: [open, ready, manual]` |
| object | `review_on: { open: true, push: false }` |

**Defaults** (`defaultProjectPolicy`):

| Trigger | Default | Domain |
| --- | --- | --- |
| `open` | `true` | `reviewOn.open` |
| `ready` | `true` | `reviewOn.ready` |
| `push` | `false` | `reviewOn.push` |
| `reopen` | `false` | `reviewOn.reopen` |
| `manual` | `true` | `reviewOn.manual` |

`review_on` is applied to webhook events (`open`, `ready`, `push`, `reopen`) and to `@mira review` (`manual`).

---

### `strictness`

| Value | Default | What is published |
| --- | --- | --- |
| `strict` | | `critical`, `major`, `minor` |
| `balanced` | yes | `critical`, `major`, `minor` (quieter; `nit` no longer exists — the prompt does not emit that noise) |
| `lenient` | | `critical` and `major` only |

---

### `ignored_globs`

| Type | Default |
| --- | --- |
| `string[]` | see the table |

Default globs:

- `**/*.lock`
- `**/package-lock.json`
- `**/dist/**`
- `**/*.min.js`

Passed into the prompt (`{{ignored_globs}}`). The engine also has its own `DEFAULT_IGNORED_GLOBS` (wider — lockfiles, `node_modules`, …).

---

### `decomposition`

| Key | Type | Default |
| --- | --- | --- |
| `mode` | `'single'` (the only MVP value) | `single` |

---

### `model`

| Type | Default |
| --- | --- |
| string | empty string; the model is taken from `LLM_MODEL` |

---

## `projects` (overrides)

The key is the GitLab project path. The value is a partial project policy (any subset of the `defaults` fields).

Merge rules (`mergeProjectPolicy`):

| Field | Merge |
| --- | --- |
| `reviewOn` | field-wise (override wins) |
| `strictness` | override ?? base |
| `ignoredGlobs` | override ?? base (the array is replaced as a whole) |
| `decomposition` | field-wise |
| `model` | override ?? base |
| `locale` | override ?? base (`ru` or `en`) |

---

## Minimal example

```yaml
defaults:
  review_on: [open, ready, manual]
  strictness: balanced
  ignored_globs:
    - '**/*.lock'
  decomposition:
    mode: single
  model: "cursor-grok-4.6-high-fast"

projects:
  group/sub/project-a:
    strictness: strict
```

---

## Errors

Invalid YAML / type / enum → `PolicyConfigError` with the field path (`config.defaults.review_on[0]: …`).

### Removed keys

| Key | Load error | Use instead |
| --- | --- | --- |
| `profile` | `<path>.profile: removed; stack advice now lives in a worker harness pack prompt` | pack prompt |
| `context_budget` | `<path>.context_budget: removed; the review budget now lives in the worker harness pack (review.maxChunkTokens)` | `review.maxChunkTokens`, `review.estimate` |
| `contextBudget` | `<path>.contextBudget: removed; the review budget now lives in the worker harness pack (review.maxChunkTokens)` | `review.maxChunkTokens`, `review.estimate` |

`<path>` is the YAML path of the object that contains the key, for example `config.defaults` or `config.projects.group/app`.

---

## See also

- [environment.md](./environment.md) — `MIRA_POLICY_CONFIG`
- [harness.md](./harness.md) — pack prompts and `review.maxChunkTokens`
- [../02-guides/configure-project-policy.md](../02-guides/configure-project-policy.md)
- `deploy/config.example.yml`
