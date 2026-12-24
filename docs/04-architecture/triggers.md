# Triggers: how Mira learns there is work

Every way to start a review reduces to one type — a **`ReviewJob`** on the
queue. The core and the pipeline **do not depend** on the event source:
a webhook or ChatOps both use the shared `Queue.enqueue` contract.

> Product constraint: **no GitLab CI/CD pipelines** (C-1).
> A GitLab webhook **is not** a pipeline; it is a project- or group-level
> integration.

## Options at a glance

| Option | Latency | GitLab permissions | Status | Role |
| --- | --- | --- | --- | --- |
| **B. Webhook** | Seconds | Hook setup (hand-made or `MIRA_AUTO_WEBHOOK`) + write | ✅ implemented, `ROLE=api` | Primary; auto-webhook optional |
| **C. ChatOps** | On command | Read comments + write the reply | 🔜 parser in `core/chatops/` | Re-review, ignore |

Polling was removed in v1.1.

## Normalization: everything → ReviewJob

```mermaid
flowchart LR
    WH[Webhook mrEventToJob] --> N[ReviewJob]
    CHAT[ChatOps + Note hook] -.-> N
    N --> Q[(Queue.enqueue)]
    Q --> W[Worker / Pipeline]
```

`ReviewJob` fields (`src/core/domain/index.ts`):

- `projectId` — the GitLab project path (`path_with_namespace`);
- `mrIid`, `headSha`;
- `trigger` — `open` | `ready` | `push` | `reopen` | `poll` | `manual` | …;
- `enqueuedAt` — ISO timestamp.

`RabbitQueue` dedups on `(projectId, mrIid, headSha)` for **pending** jobs.

---

## `review_on` policy (defaults)

From `src/core/policy/defaults.ts` (matches [../03-reference/policy-config.md](../03-reference/policy-config.md)):

| Flag | Default | Meaning |
| --- | --- | --- |
| `open` | `true` | Initial MR state (non-draft) |
| `ready` | `true` | Draft → ready |
| `push` | `false` | New commits after a review — one `@mira review` hint, no automatic review |
| `reopen` | `false` | Reopen an MR |
| `manual` | `true` | `@mira review` / CLI |

Default philosophy: **review the MR's initial state**, not every fixup push;
a re-review is deliberate (`manual`) or via `push: true` in the project policy.

---

## Option B — Webhook

`ROLE=api` serves the webhook. A hook is created by hand, or by Mira itself with
`MIRA_AUTO_WEBHOOK`:

- `src/entrypoints/api/parse-webhook-event.ts` — pure parse/normalize;
- `src/entrypoints/api/server.ts`, `debounce.ts` — the HTTP layer (phase 2).

### GitLab subscription

- **Merge Request Hook** — open/update/reopen/merge/close;
- **Pipeline Hook** — wake a pending or published review for a fresh GitLab API read;
- **Note Hook** — MR comments for ChatOps.

Security: `X-Gitlab-Token`, a fast `202` after acceptance (do not hold the
connection for the duration of the review).

### Which MR events become a job (`mrEventToJob`)

```mermaid
flowchart TD
    E[Merge Request Hook] --> A{action?}
    A -->|open| D1{draft?}
    D1 -->|no + reviewOn.open| GO[ReviewJob trigger=open]
    D1 -->|yes| SKIP[Wait for ready]
    A -->|reopen + reviewOn.reopen| GO2[trigger=reopen]
    A -->|update| U{draftTransition?}
    U -->|yes + reviewOn.ready| GO3[trigger=ready]
    U -->|hasNewCommits + reviewOn.push| GO4[trigger=push]
    U -->|otherwise| SKIP2[Ignore: labels, title, fixup push]
    A -->|merge / close| FIN[Do not review]
```

Trigger rules are implemented by `pickMrTrigger` in `mr-event-to-job.ts`.
Even events that do not start a review can wake [CI watches](presence-and-ci-wait.md).

### Debounce (phase 2)

A burst of pushes inside the window becomes one job for the latest SHA;
intermediate ones are cancelled.
Module: `src/entrypoints/api/debounce.ts`.

---

## Auto-webhook (optional)

Giving the bot the Maintainer role is the onboarding signal. When
`MIRA_AUTO_WEBHOOK=true`, the `api` role reconciles every
`MIRA_HOOK_RECONCILE_MS` and keeps exactly one Mira hook per project. The hook
URL is `MIRA_PUBLIC_URL/webhook`, with merge request, pipeline and note events.
Reconciliation updates existing hooks missing `pipeline_events`. For hand-made
hooks, enable **Pipeline events** in GitLab. Job and push events are not needed. Events
that arrive after the bot is removed are dropped. The feature is off by
default.

---

## Option C — ChatOps and the assistant (phase 2+)

Command parser: `src/core/chatops/parse-chat-ops.ts`. Note router: `classifyNote` in
`src/core/chatops/classify-note.ts` (deterministic, no LLM).

### Commands

| Command | Action |
| --- | --- |
| `@mira review` | Enqueue a job with `trigger=chatops` and the current `headSha`. Bypasses `seen` — a re-review of the same SHA, including on a closed or merged MR |
| `@mira review --full` | `{ kind: 'review', full: true }` — the scope is the full MR |
| `@mira ревью` / «давай новое ревью» and other imperatives around `ревью`/`review` | The same `{ kind: 'review' }` |
| `@mira ignore <fingerprint>` | `IgnoreStore.ignore` — do not publish the finding again |
| `@mira unignore <fingerprint>` | `IgnoreStore.unignore` — publish the finding again |
| `@mira status` | `{ kind: 'status' }` — a reply from the store, no model: commands in flight for the MR and the last recorded review (`ReviewStatusQuery.listReviews`, `CommandLedger.listActive`) |
| `@mira help` | `{ kind: 'help' }` — a reply with the command list, no model. A bare `@mira` with nothing after it gets the same reply |
| `@mira describe` | `{ kind: 'rewrite-description' }` — same as the natural-language rewrite below |
| `@mira` + «улучши/перепиши … описание / mr сообщение» | `{ kind: 'rewrite-description' }` — the assistant writes the description, `VcsWriter.updateMrDescription`, a short reply in the thread |
| Malformed `ignore` / `unignore`, unsupported slash commands or `@mira dance` | Local joke and `@mira help` hint, no model |

Start a request with a fresh, standalone `@mira`. Short greetings and polite
openings such as `Hi, @mira` and `Could you @mira` are fine. Other prose
before the mention is not discarded: `Tell Bob to type @mira review` is
ignored, even across lines. A question ending in `? @mira` is chat only.
Markdown block quotes, code blocks, inline code and HTML comments do not count.
Shortcuts must match the complete request, including rewrite aliases. The
legacy `review when ready?` shortcut is an ordinary immediate review request,
not a scheduler. `@mira help me understand this retry` goes to the assistant.

### Natural requests

See [ADR 005](adr/005-confirmed-intent-routing.md). On live publication, after
shortcuts, an addressed note with a known author, note ID, discussion and head
can select an action. For example, `@mira take another look` can start a review,
`@mira polish the description` can update the MR, and `@mira what failed in CI?`
reads current jobs without sending traces to the classifier. The status note is
edited in place. Dry runs and incomplete identities retain ordinary chat.

Explicitly marked examples and reported speech addressed to Mira are ordinary
chat, not tool requests. Recognized conditions and compound requests bypass
local action selection and are not learned as shortcuts. Core rechecks the
original text on worker return: a conditional action needs a new instruction,
and a proposed review or description change from a compound request needs
confirmation. These checks use language patterns, not a full grammar.

Core resolves each eligible natural request in this order:

1. Check up to 500 recent examples in the project and context (`mr`, `summary`,
   `finding`, `thread`). Matching ordered concepts with unopposed positive
   feedback win. A disputed key skips both local shortcuts below.
2. Look up the complete normalized phrase in the built-in English/Russian
   [vocabulary](../../src/core/assistant/intent-vocabulary.ts). Templates expand
   once at startup, not into Postgres. “Take another look” means check the fix
   under a finding, request a review on the MR or summary, and ask for
   clarification in an ordinary thread.
3. Try one insertion, deletion, substitution or adjacent transposition in
   one unknown word (both spellings at least five letters). Never drop a
   word. Multiple possible intents fall through. A spelling correction
   cannot launch a review or change the description without confirmation.
4. On a miss, rank project examples by cosine similarity of concept sets.
   Send up to eight unopposed examples to the worker for classification.

Core validates actions from every route. The worker cannot supply targets.
Skipping classification does not skip the model call for a code answer,
review or description. CI status, review status and help need no model.

For ambiguous actions, answer the bot's question with `@mira yes` or `@mira no`
within ten minutes. Only the next addressed turn from that participant in the
same MR, discussion and head can confirm. A natural-language mute or unmute
always needs confirmation and a finding authored by the configured bot.
The fingerprint comes from that finding. Explicit shortcuts remain available.

`@mira correct` / `@mira wrong` give feedback after a completed interpretation;
they do not repeat or undo it. A rejected or conflicting mapping is no longer
eligible for automatic reuse. `chat_intent_turn` stores a hashed author key,
scope, cursor and temporary proposal. Expired rows are swept on subsequent
traffic after a day. `chat_intent_example` stores normalized short phrases,
intent and feedback counts, not author IDs or threads. Links, handles, code
punctuation and common credential labels are excluded; plain text may still
contain personal information. Treat examples as project data. To forget a
mapping, delete its rows for the project, context and phrase. Monitor
`intent.lookup`, `intent.decision`, `intent.feedback` without logging phrases.
The in-process counters are `intent_routes_total` by `source` (`command`,
`project`, `dictionary`, `typo`, `classifier`) and `intent_feedback_total` by
`outcome` (`accepted`, `cancelled`, `rejected`). For the natural-language
local hit rate, divide project + dictionary + typo by those three plus
classifier. These count routing decisions, not completed model calls or accuracy.

### Dialogue (→ assistant, not a `ReviewJob`)

| Signal | Channel | Action |
| --- | --- | --- |
| `@mira why is this helper here?` on the MR | `root` | Answer the question using the current MR context |
| `@mira check my fix` in a human or bot discussion | `thread` | Answer in that discussion using earlier messages and the original diff location when available |
| No explicit mention, even under Mira's own finding, summary or reply | — | Skip without fetching the discussion, posting a status or calling the worker |

Completed summaries and findings include short examples of how to ask. A
follow-up is a new `reply` command. Only messages before the question enter
the history; the original question (including snippets) is sent separately.
If reading a supplied discussion ID fails, core retries once. On a second
failure it replies in place asking the user to retry, without routing the
question as a new MR conversation. Explicit commands still work.

For thread replies the worker separates the opening comment from later turns.
It highlights up to nine lines from the current diff at the original location,
using the finding heading for non-inline findings. If the location no longer
matches a hunk, the worker keeps the discussion and full diff without an excerpt.
The worker checks the specific issue against the head at dispatch, not the
old anchor or the note webhook SHA. This does not resolve the thread, change
approval or enqueue a review. To force another review, use `@mira review`.

The worker uses the pack's [assistant prompt](../03-reference/harness.md).
Core publishes the result with `<!-- mira:reply -->`. Dry-run
(`MIRA_PUBLISHER=log`): engine + log, no POST. Out of scope: `@mira kill`.
Description changes use the same rewrite-description handler as `@mira describe`.

On a live GitLab publish, core first posts a playful status note in the same
thread (`<!-- mira:status -->`): queued, connecting to the model family
(Claude, Deepseek, …), and the task. When the worker finishes, core **edits
that same note** into the answer, the rewrite confirmation, a short
"review ready" line, or a playful error that asks the user to tell their
boss or the owner. `@mira ignore` posts a one-line confirmation.

**Skip:** system notes, edits (`action` ≠ `create`), the bot's notes (username),
its own replies with `<!-- mira:reply -->`, and status notes with
`<!-- mira:status -->`.

Source: **Note Hook** (webhook). The `object_attributes.discussion_id` field is
for `getDiscussion` and for replying in the thread; comment polling is not
implemented.

> Even with `push: false`, a **manual review always** takes the current commit SHA.

### Description rewrites

`@mira describe` and natural-language rewrites use the same
[description template](../03-reference/harness.md#mr-description-and-review).
For live updates, core compares the draft with the description saved in the
command. If it drops recognized Markdown links, uploads, issue references or
checklist lines, Mira warns in the original thread instead of replacing the
description. This literal check cannot validate the meaning of prose.

Core also reads the current description just before writing. An intervening edit
retires the draft as stale and prompts the user to run `@mira describe` again.
If the draft is already present, only the confirmation is needed. A failed read
prevents a write. The GitLab GET and PUT are separate requests, so an edit
between them can still race the update.

---

## Why NOT GitLab CI/CD

| CI/CD pipeline | Mira triggers |
| --- | --- |
| Started from `.gitlab-ci.yml` in the repository | An independent Mira service |
| Requires a runner and job artifacts | Read GitLab API / webhook |
| Mixes review with build/test | Advisory comments on the MR |
| **Forbidden by constraint C-1** | Webhook / ChatOps |

Webhooks **do not violate** C-1: they are not pipeline jobs.

## MVP process diagram

```mermaid
flowchart TB
    subgraph Process["one role per process"]
        HEALTH[/healthz]
        WORKER[runWorker]
        Q[(RabbitQueue)]
    end

    GL[(GitLab API)]
    Q --> WORKER
    WORKER --> PIPE[createReviewPipeline]
    PIPE --> GL
    PIPE --> CUR[Cursor CLI]
```

Scaling: run more `orchestrator` and worker containers; `api` stays a single replica (it runs the hook reconcile).

## Related material

- Trigger policy in YAML — [../03-reference/policy-config.md](../03-reference/policy-config.md)
- Pipeline after dequeue — [review-pipeline.md](./review-pipeline.md)
- Role deployment — [../05-operations/deployment.md](../05-operations/deployment.md)
