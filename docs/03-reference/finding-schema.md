# Findings schema (JSON)

Agent wire contract: **snake_case** JSON. Validation: `schema/findings.schema.json` (JSON Schema draft 2020-12) via `validateFindings()` (`src/core/findings/validateFindings.ts`). The review prompt is the pack file `prompts/review.md`.

The agent writes `./findings.json` in the workspace and duplicates the same JSON in a fenced ` ```json ` on stdout.

## Root object

| Field (wire) | Type | Required | Domain (camelCase) | Description |
| --- | --- | --- | --- | --- |
| `verdict` | enum | yes | `verdict` | `ok` \| `risks` \| `blockers` |
| `summary` | string, minLength 1 | yes | `summary` | MR overview |
| `findings` | array | yes | `findings` | Findings |
| `degradations` | string[] | no | `degradations` | Missing context |

`additionalProperties: false` — extra top-level keys are forbidden.

---

## `verdict`

| Value | Meaning (prompt) |
| --- | --- |
| `ok` | No significant risks |
| `risks` | There are problems, but they do not block the merge |
| `blockers` | Must be fixed before merge |

---

## `findings[]`

| Field (wire) | Type | Required | Domain | Description |
| --- | --- | --- | --- | --- |
| `severity` | enum | yes | `severity` | see below |
| `category` | enum | yes | `category` | see below |
| `file_path` | string | yes | `filePath` | Path from the repo root |
| `message` | string | yes | `message` | Wording |
| `line_start` | integer ≥1 | no | `lineStart` | First line |
| `line_end` | integer ≥1 | no | `lineEnd` | Last line |
| `rationale` | string | no | `rationale` | Why it matters |
| `suggestion` | string | no | `suggestion` | How to fix |
| `confidence` | enum | no | `confidence` | `high` \| `medium` \| `low` |

---

## Enum: `severity`

Severity is determined **by the consequences of ignoring** the finding. Every finding
**must** have a `severity`. Findings about unlikely risks (<5%), obvious
facts, and technical noise are **not emitted**.

| Value | Meaning |
| --- | --- |
| `critical` | Work cannot correctly continue without a fix or an explicit decision |
| `major` | A substantial or likely (50%–100%) risk / an important remark; work can continue, but the risk must be named |
| `minor` | An insignificant or possible (5%–50%) risk; does not block the work |

---

## Enum: `category`

`bug` \| `security` \| `perf` \| `requirements` \| `maintainability` \| `style`

---

## Enum: `confidence`

`high` \| `medium` \| `low` — when confidence is low the agent must lower the severity or drop the finding.

---

## Mapping wire → domain

Functions `toReviewResult()` / `toFinding()` in `validateFindings.ts`:

| Wire (snake_case) | Domain (camelCase) |
| --- | --- |
| `file_path` | `filePath` |
| `line_start` | `lineStart` |
| `line_end` | `lineEnd` |

The other fields share the same name.

---

## Extracting the result

The worker validates the model output against this schema
(`src/worker/handlers/review/validate-findings.ts`) and returns a `ReviewResult`.
A response that fails validation is a unit error, not a published review.

---

## Example (wire)

```json
{
  "verdict": "risks",
  "summary": "Short MR overview.",
  "findings": [
    {
      "severity": "major",
      "category": "bug",
      "file_path": "src/handler.ts",
      "line_start": 10,
      "message": "Null is not handled",
      "confidence": "high"
    }
  ],
  "degradations": ["Failed to read config/prod.yml"]
}
```

---

## See also

- [domain-types.md](./domain-types.md)
- [../04-architecture/review-pipeline.md](../04-architecture/review-pipeline.md)
