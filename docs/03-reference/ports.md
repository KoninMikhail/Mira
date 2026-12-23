# Ports (`core`)

Source: `src/core/ports/index.ts`. Implementations — `src/adapters/*` (wired in `src/entrypoints/main.ts`).

## Summary: port → adapter

| Port | Implementation (MVP) | Note |
| --- | --- | --- |
| `VcsReader` | `GitLabReader` | `src/adapters/vcs/gitlab/reader.ts` |
| `VcsCiReader` | `GitLabCiReader` | `src/adapters/vcs/gitlab/ci-reader.ts` — MR pipelines/jobs |
| `VcsWriter` | `GitLabWriter` | phase 2; not wired in MVP `main.ts` |
| `Publisher` | `LogPublisher` / `GitLabPublisher` | dry-run log, or GitLab notes |
| `Queue` | `RabbitQueue` | RabbitMQ; ack after review |
| `StateStore` | `SqliteStateStore` | SQLite |
| `IgnoreStore` | `SqliteStateStore` | the same class |
| `Clock` | inline `{ now: () => new Date() }` | in `main.ts`, no separate adapter |
| `Translator` | `I18nTranslator` | `src/adapters/i18n` — i18next + `locales/` |
| `ProjectHookAdmin` | `GitLabHookAdmin` | `src/adapters/vcs/gitlab/hooks.ts`; used by `src/core/onboarding` |

---

## `VcsReader`

**Purpose:** read MR context (metadata + the list of changed files; the diff is local, from the checkout).

```typescript
interface VcsReader {
  getMrContext(projectId: string, mrIid: number): Promise<MrContext>;
  getMrDescription(projectId: string, mrIid: number): Promise<string>;
  getDiffRefs(projectId: string, mrIid: number): Promise<DiffRefs | undefined>;
}
```

**`MrContext`:**

| Field | Type |
| --- | --- |
| `projectId` | `string` |
| `mrIid` | `number` |
| `title` | `string` |
| `description` | `string` |
| `sourceBranch` | `string` |
| `targetBranch` | `string` |
| `headSha` | `string` |
| `changedFiles` | `ChangedFile[]` |

---

## `VcsCiReader`

**Purpose:** MR description + jobs of the newest pipeline for the SHA (presence / wait).
Classification of required vs `when: manual` lives in `core/ci`, not in the adapter.

```typescript
interface VcsCiReader {
  getPresenceSnapshot(projectId: string, mrIid: number, sha: string): Promise<PresenceSnapshot>;
  getJobTrace(projectId: string, jobId: number): Promise<string>;
}
```

**`PresenceSnapshot`:** `description: string`, `jobs: CiJob[]` (`id`, `name`, `status`, `when`, `allowFailure`).
**`getJobTrace`:** raw job log; truncation is in `core/ci`. Called only when red, not on WAIT.

---

## `VcsWriter`

**Purpose:** writes to the MR (notes, discussions, inline, advisory Approve,
description edit); idempotency is the publisher's concern.

```typescript
interface VcsWriter {
  listNotes(projectId: string, mrIid: number): Promise<MrNote[]>;
  createNote(projectId: string, mrIid: number, body: string): Promise<MrNote>;
  updateNote(projectId: string, mrIid: number, noteId: number, body: string): Promise<MrNote>;
  listDiscussions(projectId: string, mrIid: number): Promise<MrDiscussion[]>;
  getDiscussion(
    projectId: string,
    mrIid: number,
    discussionId: string,
  ): Promise<MrDiscussion>;
  addDiscussionNote(
    projectId: string,
    mrIid: number,
    discussionId: string,
    body: string,
  ): Promise<MrNote>;
  createDiscussion(
    projectId: string,
    mrIid: number,
    body: string,
    position?: InlinePosition,
  ): Promise<MrDiscussion>;
  resolveDiscussion(
    projectId: string,
    mrIid: number,
    discussionId: string,
    resolved: boolean,
  ): Promise<void>;
  approveMr(projectId: string, mrIid: number, sha: string): Promise<void>;
  unapproveMr(projectId: string, mrIid: number): Promise<void>;
  updateMrDescription(projectId: string, mrIid: number, description: string): Promise<void>;
}
```

**Helper types:**

```typescript
interface MrNote {
  id: number;
  body: string;
  author?: string;
  position?: { path: string; line?: number }; // Original diff anchor, old side for deletions.
  system: boolean;
}

interface MrDiscussion {
  id: string;
  notes: MrNote[];
  resolved: boolean;
  individualNote: boolean;
}

interface InlinePosition {
  baseSha: string;
  startSha: string;
  headSha: string;
  newPath: string;
  oldPath?: string;
  newLine?: number;
  oldLine?: number;
}
```

Model calls are not a core port. The worker owns `LlmRunner` and `ToolCatalog`
(`src/worker/ports/`). See [worker-layer.md](../04-architecture/worker-layer.md).

---

## `Publisher`

**Purpose:** publish a finished review (MVP — structured log only).

```typescript
interface PublishInput {
  job: JobKey;
  result: ReviewResult;
}

interface Publisher {
  publish(input: PublishInput): Promise<void>;
}
```

---

## `Queue`

**Purpose:** job buffer between trigger and worker; dedup by `JobKey`.

```typescript
interface Queue {
  /** `false` if a job with the same JobKey is already pending */
  enqueue(job: ReviewJob): Promise<boolean>;
  dequeue(): Promise<ReviewJob | undefined>;
  size(): Promise<number>;
}
```

---

## `StateStore`

**Purpose:** durable idempotency by the full `ReviewKey` (SHA + prompt/partition versions).

```typescript
interface ReviewKey extends JobKey {
  promptVersion: string;
  partitionVersion: string;
}

interface StateStore {
  seen(key: ReviewKey): Promise<boolean>;
  record(key: ReviewKey, result: ReviewResult): Promise<void>;
}
```

---

## `IgnoreStore`

**Purpose:** mute findings by fingerprint (`@mira ignore`); key `(projectId, mrIid)`.

```typescript
interface IgnoreStore {
  ignore(projectId: string, mrIid: number, fingerprint: string): Promise<void>;
  ignored(projectId: string, mrIid: number): Promise<Set<string>>;
}
```

---

## `Clock`

**Purpose:** wall-clock for testability (enqueue timestamps, metrics).

```typescript
interface Clock {
  now(): Date;
}
```

---

## `Translator`

**Purpose:** fixed bot copy (presence lines, engine-down comments, publisher chrome).
`core` passes locale, namespace, and key. Catalog files and i18next live in
`src/adapters/i18n` (`I18nTranslator`).

```typescript
interface Translator {
  text(locale: ReviewLocale, namespace: string, key: string, vars?: TranslationVars): string;
  list(locale: ReviewLocale, namespace: string, key: string): readonly string[];
}
```

`list` throws when the catalog value is not a string array. `ReviewLocale` is `ru` | `en`
(project policy). `TranslationVars` is a flat map of string or number for `{{name}}`.

---

## `ProjectHookAdmin`

**Purpose:** project webhook administration under the bot token. Adapter:
`GitLabHookAdmin` (`src/adapters/vcs/gitlab/hooks.ts`). Used by `src/core/onboarding`.

```typescript
interface ProjectHookAdmin {
  listProjects(minAccessLevel: number): Promise<ProjectRef[]>;
  listHooks(projectId: number): Promise<ProjectHook[]>;
  createHook(projectId: number, spec: HookSpec): Promise<void>;
  updateHook(projectId: number, hookId: number, spec: HookSpec): Promise<void>;
  deleteHook(projectId: number, hookId: number): Promise<void>;
}
```

---

## See also

- [domain-types.md](./domain-types.md) — `JobKey`, `ReviewJob`, `ReviewContext`, `ReviewResult`, …
- [../04-architecture/overview.md](../04-architecture/overview.md)
