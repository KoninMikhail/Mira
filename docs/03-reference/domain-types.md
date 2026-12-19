# Domain types

Source: `src/core/domain/index.ts`. Framework-agnostic; they do not depend on GitLab or the model API.

## Enumerations

| Name | Values | Purpose |
| --- | --- | --- |
| `Severity` | `critical` \| `major` \| `minor` | Finding severity (by the consequences of ignoring it) |
| `Verdict` | `ok` \| `risks` \| `blockers` | Overall MR verdict |
| `FindingCategory` | `bug` \| `security` \| `perf` \| `requirements` \| `maintainability` \| `style` | Finding class |
| `Confidence` | `high` \| `medium` \| `low` | Reviewer confidence |
| `TriggerKind` | `open` \| `ready` \| `push` \| `reopen` \| `chatops` \| `poll` \| `manual` | Why the job was enqueued |

---

## `JobKey`

Idempotency anchor: the same `(project, mr, sha)` is not reviewed again by an auto-trigger.
`@mira review` / CLI bypass `seen`.

| Field | Type | Description |
| --- | --- | --- |
| `projectId` | `string` | GitLab project ID or path |
| `mrIid` | `number` | Merge request IID |
| `headSha` | `string` | HEAD commit SHA |

---

## `ReviewJob`

```typescript
interface ReviewJob extends JobKey {
  trigger: TriggerKind;
  enqueuedAt: string; // ISO-8601
}
```

---

## `ChangedFile`

| Field | Type | Description |
| --- | --- | --- |
| `path` | `string` | Path in the repo |
| `oldPath` | `string?` | Previous path on rename |
| `isBinary` | `boolean` | Binary file |
| `isNew` | `boolean` | New file |
| `isDeleted` | `boolean` | Deleted file |

---

## `ReviewContext`

Input to the review engine (one MR, or a unit after decomposition).

| Field | Type | Description |
| --- | --- | --- |
| `job` | `JobKey` | MR/SHA identity |
| `title` | `string` | MR title |
| `description` | `string` | MR description |
| `sourceBranch` | `string` | Source branch |
| `targetBranch` | `string` | Target branch |
| `changedFiles` | `ChangedFile[]` | Changed files |
| `diff` | `string` | Unified diff (`target...source`), from the local checkout |
| `ci` | `CiContext?` | Required-CI outcome plus failed jobs |

### `CiContext`

| Field | Type | Description |
| --- | --- | --- |
| `status` | `green` \| `red` \| `none` \| `timeout` | Required-CI outcome |
| `failures` | `CiFailure[]` | Failed blocking jobs (name, status, truncated log) |

---

## `ReviewUnit`

| Field | Type | Description |
| --- | --- | --- |
| `id` | `string` | Unit ID after partition |
| `context` | `ReviewContext` | Slice context |

---

## `Finding`

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `severity` | `Severity` | yes | Severity |
| `category` | `FindingCategory` | yes | Class |
| `filePath` | `string` | yes | Path from the repo root |
| `message` | `string` | yes | Short wording |
| `lineStart` | `number?` | no | First line (1-based) |
| `lineEnd` | `number?` | no | Last line (1-based) |
| `rationale` | `string?` | no | Why it matters |
| `suggestion` | `string?` | no | Suggested fix |
| `confidence` | `Confidence?` | no | Confidence |

---

## `ReviewResult`

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `verdict` | `Verdict` | yes | MR outcome |
| `summary` | `string` | yes | Overview for the comment |
| `findings` | `Finding[]` | yes | List of findings |
| `degradations` | `string[]?` | no | Gaps in context / analysis |

---

## See also

- [finding-schema.md](./finding-schema.md) — wire JSON → domain
- [ports.md](./ports.md) — `ReviewKey`, ports
- [../01-concepts/domain-glossary.md](../01-concepts/domain-glossary.md)
