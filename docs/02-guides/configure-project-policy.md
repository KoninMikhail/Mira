# Configure project policy

Policy decides **when** to enqueue a review (`review_on`), the finding-filter **strictness**, **ignored** paths, and context/model parameters. It is loaded from a YAML file; secrets (tokens) are **not** stored in YAML — only in env.

A project connects when the bot is Maintainer and `MIRA_AUTO_WEBHOOK` is on, or when the project has a hand-made webhook.

Parsing: `src/config/policy-config.ts`. Types and merge: `src/core/policy/`. Example file: `deploy/config.example.yml`.

---

## Connecting the file

1. Copy and adapt the example:

```bash
cp deploy/config.example.yml /path/to/mira-config.yml
```

2. Point at the path via env (read in `loadPolicy()` — `src/entrypoints/main.ts`):

```bash
export MIRA_POLICY_CONFIG=/path/to/mira-config.yml
```

In Docker (`deploy/docker-compose.yml`) the file is mounted as `/etc/mira/config.yml` and `MIRA_POLICY_CONFIG=/etc/mira/config.yml` is set.

If `MIRA_POLICY_CONFIG` is **not set**, the service starts with `defaultProjectPolicy`.

The `api` and `orchestrator` roles and the worker read this file. There is no separate manual CLI.

---

## YAML structure

The document root is an object with `defaults` and `projects`:

```yaml
defaults:          # default policy for all projects
  …

projects:          # optional: per-project overrides
  group/sub/project-a:
    …
```

Keys in YAML are **snake_case** (`review_on`, `ignored_globs`). The parser also accepts camelCase for some fields (`reviewOn`, `ignoredGlobs`, …).

On a validation error — `PolicyConfigError` with the path to the field (for example `config.defaults.strictness: expected one of strict, balanced, lenient, got "nope"`).

---

## Section `defaults`

The full `ProjectPolicy` after merge with the code defaults (`defaultProjectPolicy` in `src/core/policy/defaults.ts`):

| YAML field | Type | Default in code | Description |
| --- | --- | --- | --- |
| `review_on` | array of strings **or** an object with bools | `[open, ready, manual]` | Triggers: `open`, `ready`, `push`, `reopen`, `manual` |
| `strictness` | `strict` \| `balanced` \| `lenient` | `balanced` | Finding-filter thresholds in normalize |
| `ignored_globs` | array of strings | lock, `dist/**`, `*.min.js` | Globs for partition/normalize |
| `decomposition.mode` | `single` | `single` | MVP: one review unit per MR |
| `model` | string | `cursor-grok-4.6-high-fast` | Model for `CliHeadlessEngine` in the worker |
| `locale` | `ru` \| `en` | `ru` | Language of fixed bot comments (verdict labels, presence lines). Model text follows the prompt |

`review_on` as an array is the list of **enabled** triggers. As an object — each trigger is its own bool field (`open: true`, `push: false`, …).

`push` and `reopen` come from the Merge Request Hook.

The strings for that `locale` live in `locales/<lng>/*.json`. A deployment that wants its own wording sets `MIRA_LOCALES_DIR` to a directory with the same layout. A file that is missing there is taken from the copy shipped with the image.

---

## Section `projects` (overrides)

The key is the GitLab project path (`group/sub/project`). The value is a **partial** policy; fields are deep-merged with `defaults` through `mergeProjectPolicy()` / `resolvePolicy()` (`src/core/policy/merge.ts`):

- `reviewOn` — field by field (a partial does not replace the whole object).
- `strictness`, `ignoredGlobs`, `model` — replaced entirely when set.
- `decomposition` — merged by nested fields.

Effective policy for an MR:

```typescript
resolvePolicy(config, projectPath)
// = mergeProjectPolicy(config.defaults, config.projects[projectPath] ?? {})
```

If the project is not in `projects`, only `defaults` is used.

---

## Configuration example

The file `deploy/config.example.yml` (adapted for a local pilot):

```yaml
defaults:
  review_on: [open, ready, manual]
  strictness: balanced
  ignored_globs:
    - '**/*.lock'
    - '**/package-lock.json'
    - '**/dist/**'
    - '**/*.min.js'
  decomposition:
    mode: single
  model: "cursor-grok-4.6-high-fast"

projects:
  devops/ai-agents/mira-review-bot:
    strictness: strict
```

Start the service with this file:

```bash
export MIRA_POLICY_CONFIG=./deploy/config.example.yml
npm run start:ts
```

For `devops/ai-agents/mira-review-bot` the effective policy is `strictness: strict`; the other fields come from `defaults`.

---

## Where policy is applied

| Component | Use |
| --- | --- |
| Webhook ingress | `reviewOn` — whether to enqueue a job |
| Pipeline | `resolvePolicy(projectId)` → partition (ignored_globs), normalize (strictness), engine (model) |
| Worker | the same `resolvePolicy(projectId)` as the pipeline |

Pipeline details — [review-pipeline.md](../04-architecture/review-pipeline.md). The table of all fields — [policy-config.md](../03-reference/policy-config.md).

---

## Checking YAML without starting the service

The parser is pure — it can be called from a test or a REPL:

```typescript
import { readFileSync } from 'node:fs';
import { parsePolicyConfig } from './src/config/policy-config.ts';

const config = parsePolicyConfig(readFileSync('deploy/config.example.yml', 'utf8'));
```

Invalid YAML or fields produce a `PolicyConfigError`.

---

## Removed keys

| Key | Load error | Use instead |
| --- | --- | --- |
| `profile` | `<path>.profile: removed; stack advice now lives in a worker harness pack prompt` | pack prompt |
| `context_budget` | `<path>.context_budget: removed; the review budget now lives in the worker harness pack (review.maxChunkTokens)` | `review.maxChunkTokens`, `review.estimate` |
| `contextBudget` | `<path>.contextBudget: removed; the review budget now lives in the worker harness pack (review.maxChunkTokens)` | `review.maxChunkTokens`, `review.estimate` |

`<path>` is the YAML path of the object that contains the key, for example `config.defaults` or `config.projects.group/app`.

## Next

- Harness prompts and the review budget — [harness.md](../03-reference/harness.md)
- How a review starts — [run-review-poc.md](./run-review-poc.md)
- Deployment with a mounted config — [deployment.md](../05-operations/deployment.md)
- Service environment variables — [environment.md](../03-reference/environment.md)
