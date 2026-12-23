# Worker wire contract

`core` sends commands to the worker, and the worker sends results back, over RabbitMQ. The types, limits, and codec live in `src/contracts/worker/`. This package imports only `node:` built-ins and its own files.

## Versioning

`schemaVersion` is the number `2` (`WORKER_SCHEMA_VERSION`). Decoders return a fresh object that contains only known fields. Unknown keys are dropped, not rejected. An optional field that is absent in the input is omitted on output; it is never set to `undefined`.

A new optional field is a minor change and keeps `schemaVersion: 2`. Renaming or removing a field, adding a required field, or changing a meaning needs a new `schemaVersion`. Core and workers of one release use the same version; there is no dual-version window. See [Upgrading from schema v1](../02-guides/customize-harness.md#upgrading-from-schema-v1).

## Limits

| Limit | Value |
| --- | --- |
| Command size | 1 MiB (`MAX_COMMAND_BYTES` = 1_048_576) |
| Result size | 1 MiB (`MAX_RESULT_BYTES` = 1_048_576) |
| `commandId` | non-empty, at most 200 characters |
| `failure.message` | at most 400 characters, already redacted |
| Credentials | never on the bus. `repo.httpUrl` has no `@` |

`encodeCommand` / `encodeResult` throw `too-large` when the encoded buffer is larger than 1 MiB. `decode*` throw `too-large` before parsing.

## Command fields

`WorkerCommandOf<K>` is the command header plus `payload` for `kind`. `kind` is `review`, `describe`, or `reply`.

### Header

| Field | Type | Required | Rule |
| --- | --- | --- | --- |
| `schemaVersion` | `2` | yes | Any other value is rejected |
| `kind` | `WorkerKind` | yes | `review` \| `describe` \| `reply` |
| `commandId` | `string` | yes | Non-empty, at most 200 characters |
| `attempt` | `number` | yes | Integer `>= 1` |
| `issuedAt` | `string` | yes | ISO-8601 that `Date.parse` accepts and that ends with `Z` |
| `deadlineAt` | `string` | yes | Same timestamp rule, strictly later than `issuedAt` |
| `route` | `string` | yes | Matches `ROUTE_NAME_PATTERN` (`^[a-z][a-z0-9_-]{0,62}$`) |
| `model` | `string` | yes | Non-empty |
| `target` | `TargetRef` | yes | See below |
| `repo` | `RepoRef` | yes | See below |
| `mr` | `MrSnapshot` | yes | See below |
| `policy` | `PolicySnapshot` | yes | See below |
| `payload` | `PayloadByKind[kind]` | yes | Shape depends on `kind` |

### `target`

| Field | Type | Required | Rule |
| --- | --- | --- | --- |
| `projectId` | `string` | yes | Non-empty. GitLab id or path, as `core` uses it |
| `projectPath` | `string` | yes | Non-empty. `group/sub/project`; today equal to `projectId` |
| `mrIid` | `number` | yes | Integer `>= 1` |
| `headSha` | `string` | yes | Non-empty. SHA `core` expects the worker to review |

### `repo`

| Field | Type | Required | Rule |
| --- | --- | --- | --- |
| `httpUrl` | `string` | yes | Non-empty. Starts with `https://` or `http://`. No `@` |
| `diffRefs` | `DiffRefs` | yes | `diffRefs.headSha` equals `target.headSha` |
| `sourceBranch` | `string` | yes | Non-empty |
| `targetBranch` | `string` | yes | Non-empty |

| Field | Type | Required | Rule |
| --- | --- | --- | --- |
| `diffRefs.baseSha` | `string` | yes | Non-empty |
| `diffRefs.startSha` | `string` | yes | Non-empty |
| `diffRefs.headSha` | `string` | yes | Non-empty. Equals `target.headSha` |

### `mr`

| Field | Type | Required | Rule |
| --- | --- | --- | --- |
| `title` | `string` | yes | |
| `description` | `string` | yes | |
| `author` | `string` | no | Omit when absent |
| `changedFiles` | `ChangedFile[]` | yes | |

| Field | Type | Required | Rule |
| --- | --- | --- | --- |
| `changedFiles[].path` | `string` | yes | |
| `changedFiles[].oldPath` | `string` | no | Previous path when renamed. Omit when absent |
| `changedFiles[].isBinary` | `boolean` | yes | |
| `changedFiles[].isNew` | `boolean` | yes | |
| `changedFiles[].isDeleted` | `boolean` | yes | |

### `policy`

| Field | Type | Required | Rule |
| --- | --- | --- | --- |
| `locale` | `ReviewLocale` | yes | `ru` \| `en` |
| `strictness` | `Strictness` | yes | `strict` \| `balanced` \| `lenient` |
| `ignoredGlobs` | `string[]` | yes | Array of strings |
| `maxFindings` | `number` | yes | Integer `>= 1`. `core` sends 50 today |

### Payload `review`

| Field | Type | Required | Rule |
| --- | --- | --- | --- |
| `trigger` | `TriggerKind` | yes | `open` \| `ready` \| `push` \| `reopen` \| `chatops` \| `poll` \| `manual` |
| `mode` | `'standard' \| 'full'` | yes | |
| `ci` | `CiContext` | no | Omit when absent |

### Payload `describe`

| Field | Type | Required | Rule |
| --- | --- | --- | --- |
| `request` | `ThreadMessage` | yes | |
| `thread` | `ThreadMessage[]` | yes | |

### Payload `reply`

| Field | Type | Required | Rule |
| --- | --- | --- | --- |
| `channel` | `'thread' \| 'root'` | yes | |
| `discussionId` | `string` | no | Omit when absent |
| `question` | `ThreadMessage` | yes | |
| `thread` | `ThreadMessage[]` | yes | |
| `ci` | `CiContext` | no | Omit when absent |
| `routing` | `{ context, examples }` | no | Context: `mr`, `finding`, `summary`, `thread`. At most eight `{ phrase, intent }` examples; phrase length ≤ 120 |

The optional `reply` output `decision` is `{ intent, mode }` where `mode` is
`run` or `ask`. Intent is one of `review`, `full_review`, `describe`, `ignore`,
`unignore`, `status`, `pipeline_status`, `help`, `check_fix`, `explain`,
`suggest`, `conversation`. Only an opted-in, matching ledger record may route
it; core chooses the target and confirmation policy. Without routing, the
worker returns an ordinary body. Roll out workers and orchestrator before
enabling the new API. No schema bump, new queue or review key change.

### `ThreadMessage` and `CiContext`

| Field | Type | Required | Rule |
| --- | --- | --- | --- |
| `role` | `'mira' \| 'user'` | yes | |
| `author` | `string` | no | Omit when absent |
| `body` | `string` | yes | |

| Field | Type | Required | Rule |
| --- | --- | --- | --- |
| `ci.status` | `CiReviewStatus` | yes | `green` \| `red` \| `none` \| `timeout` |
| `ci.failures` | `CiFailure[]` | yes | |
| `ci.failures[].jobName` | `string` | yes | |
| `ci.failures[].status` | `string` | yes | |
| `ci.failures[].excerpt` | `string` | no | Omit when the log could not be read |

## Result fields

`WorkerResultOf<K>` echoes the command's identity and reports one outcome.

### Header

| Field | Type | Required | Rule |
| --- | --- | --- | --- |
| `schemaVersion` | `2` | yes | Same versioning rule as commands |
| `kind` | `WorkerKind` | yes | `review` \| `describe` \| `reply` |
| `commandId` | `string` | yes | Echo of the command |
| `attempt` | `number` | yes | Integer `>= 1` |
| `route` | `string` | yes | Echo of the command |
| `model` | `string` | yes | Echo of the command |
| `headSha` | `string` | yes | Echo of `command.target.headSha`. `''` only for `invalid-command` results |
| `workerId` | `string` | yes | |
| `startedAt` | `string` | yes | ISO-8601 that `Date.parse` accepts and that ends with `Z` |
| `finishedAt` | `string` | yes | Same timestamp rule |
| `adapter` | `AdapterInfo` | yes | `{ name: 'none', version: '0' }` when no LLM call happened |
| `harnessRevision` | `string` | yes | `<pack>@<sha8>` of the harness pack the worker used; empty when no prompt was rendered |
| `usage` | `TokenUsage` | no | Omit when absent |
| `outcome` | `WorkerOutcome` | yes | `succeeded` or `failed` |

| Field | Type | Required | Rule |
| --- | --- | --- | --- |
| `adapter.name` | `string` | yes | |
| `adapter.version` | `string` | yes | |
| `usage.inputTokens` | `number` | yes | Present when `usage` is present |
| `usage.outputTokens` | `number` | yes | Present when `usage` is present |
| `usage.totalTokens` | `number` | yes | Present when `usage` is present |
| `usage.cacheReadTokens` | `number` | no | Omit when absent |
| `usage.cacheWriteTokens` | `number` | no | Omit when absent |
| `usage.reasoningTokens` | `number` | no | Omit when absent |

### `outcome`

| Field | Type | Required | Rule |
| --- | --- | --- | --- |
| `status` | `'succeeded' \| 'failed'` | yes | |
| `output` | kind output | yes | Only when `status` is `succeeded` |
| `degradations` | `string[]` | yes | Only when `status` is `succeeded` |
| `failure` | `WorkerFailure` | yes | Only when `status` is `failed` |

Succeeded `output` by `kind`:

| Kind | Type | Rule |
| --- | --- | --- |
| `review` | `ReviewResult` | `verdict`, `summary` string, `findings` array of `Finding`, optional `degradations` string array |
| `describe` | `DescribeOutput` | `description` string |
| `reply` | `ReplyOutput` | `body` string, optional `decision` (see [reply payload](#payload-reply)) |

| Field | Type | Required | Rule |
| --- | --- | --- | --- |
| `verdict` | `Verdict` | yes | `ok` \| `risks` \| `blockers` |
| `summary` | `string` | yes | |
| `findings` | `Finding[]` | yes | |
| `degradations` | `string[]` | no | On the review output. Omit when absent. Distinct from `outcome.degradations` |

| Field | Type | Required | Rule |
| --- | --- | --- | --- |
| `severity` | `Severity` | yes | `critical` \| `major` \| `minor` |
| `category` | `FindingCategory` | yes | `bug` \| `security` \| `perf` \| `requirements` \| `maintainability` \| `style` |
| `filePath` | `string` | yes | Path relative to the repo root |
| `message` | `string` | yes | |
| `lineStart` | `number` | no | 1-based. Omit when absent |
| `lineEnd` | `number` | no | 1-based. Omit when absent |
| `rationale` | `string` | no | Omit when absent |
| `suggestion` | `string` | no | Omit when absent |
| `confidence` | `Confidence` | no | `high` \| `medium` \| `low`. Omit when absent |

| Field | Type | Required | Rule |
| --- | --- | --- | --- |
| `failure.class` | `FailureClass` | yes | See below |
| `failure.code` | `FailureCode` | yes | Closed set below |
| `failure.message` | `string` | yes | At most 400 characters, redacted |

### Failure classes

| Class | Meaning |
| --- | --- |
| `transient` | `core` may retry |
| `permanent` | Do not retry |
| `deadline` | Deadline passed |
| `stale-input` | Head SHA missing or changed |
| `invalid-command` | Contract violation; a `core` bug |

### Failure codes

Allowed `failure.code` values, in union order: `auth`, `model`, `network`, `output`, `checkout`, `timeout`, `rate-limit`, `invalid`, `internal`. The class, not the code, decides whether `core` retries.

## Errors

`ContractError.code` is one of `malformed`, `unversioned`, `unsupported-version`, `unknown-kind`, `too-large`. `path` is the JSON path of the offending field, or `''` for a whole-message error.

Validation order for both commands and results:

| Order | Code | When |
| --- | --- | --- |
| 1 | `too-large` | Byte length (`Buffer.byteLength(x, 'utf8')` for strings) is greater than `MAX_COMMAND_BYTES` or `MAX_RESULT_BYTES` |
| 2 | `malformed` | JSON parse failure. Path `''` |
| 3 | `malformed` | Value is not a plain object (null, array, or primitive). Path `''` |
| 4 | `unversioned` | `schemaVersion` is missing. Path `schemaVersion` |
| 5 | `unsupported-version` | `schemaVersion !== 2`. Path `schemaVersion`. The message is `unsupported schema version <value>` |
| 6 | `unknown-kind` | `kind` is not in `WORKER_KINDS`. Path `kind` |
| 7 | `malformed` | Any other field. Path is that field |

## Example

Review command from `sampleReviewCommand()` in `src/contracts/worker/fixtures.ts`:

```json
{
  "schemaVersion": 2,
  "attempt": 1,
  "issuedAt": "2026-01-01T00:00:00.000Z",
  "deadlineAt": "2026-01-01T00:15:00.000Z",
  "route": "default",
  "model": "gpt-test",
  "target": {
    "projectId": "group/app",
    "projectPath": "group/app",
    "mrIid": 42,
    "headSha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  },
  "repo": {
    "httpUrl": "https://gitlab.example.com/group/app.git",
    "diffRefs": {
      "baseSha": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      "startSha": "cccccccccccccccccccccccccccccccccccccccc",
      "headSha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
    },
    "sourceBranch": "feature/x",
    "targetBranch": "main"
  },
  "mr": {
    "title": "Add parser",
    "description": "Adds a parser.",
    "author": "alice",
    "changedFiles": [
      {
        "path": "src/parser.ts",
        "isBinary": false,
        "isNew": true,
        "isDeleted": false
      }
    ]
  },
  "policy": {
    "locale": "en",
    "strictness": "balanced",
    "ignoredGlobs": ["**/*.lock"],
    "maxFindings": 50
  },
  "kind": "review",
  "commandId": "review:group/app:42:aaaa",
  "payload": {
    "trigger": "push",
    "mode": "standard",
    "ci": {
      "status": "red",
      "failures": [{ "jobName": "test", "status": "failed", "excerpt": "boom" }]
    }
  }
}
```

Review result from `sampleReviewResult()`:

```json
{
  "schemaVersion": 2,
  "kind": "review",
  "commandId": "review:group/app:42:aaaa",
  "attempt": 1,
  "route": "default",
  "model": "gpt-test",
  "headSha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "workerId": "worker-1",
  "startedAt": "2026-01-01T00:00:01.000Z",
  "finishedAt": "2026-01-01T00:01:00.000Z",
  "adapter": { "name": "openai", "version": "7.74.1" },
  "harnessRevision": "default@12345678",
  "usage": { "inputTokens": 100, "outputTokens": 20, "totalTokens": 120 },
  "outcome": {
    "status": "succeeded",
    "degradations": [],
    "output": {
      "verdict": "risks",
      "summary": "One issue.",
      "findings": [
        {
          "severity": "major",
          "category": "bug",
          "filePath": "src/parser.ts",
          "message": "Null deref",
          "lineStart": 3,
          "lineEnd": 4
        }
      ]
    }
  }
}
```

## Write your own worker

1. Consume commands from the route queue and decode them with the rules above; reject unknown `schemaVersion` values.
2. Do the work any way you like. Prompts, models, and tools are the worker's business.
3. Publish exactly one result per command attempt, echoing `commandId`, `attempt`, `route`, `model`, and `target.headSha`, and set `harnessRevision` to an identifier of your prompts and settings.
4. Report failures with the classes and codes listed in this document; core decides about retries.
