# External APIs

Facts from the adapters. Mira does not call a task tracker.

---

## GitLab REST v4

Client: `GitLabClient` (`src/adapters/vcs/gitlab/client.ts`).

| Parameter | Value |
| --- | --- |
| Base URL | `{GITLAB_BASE_URL}/api/v4/…` |
| Auth | Header `PRIVATE-TOKEN: {GITLAB_TOKEN}` |
| Pagination | `per_page` (default 50), follow `x-next-page` |
| Rate limit | Retry up to 2× on HTTP 429 (`Retry-After` or 1000 ms) |

### `GitLabReader` (`VcsReader`)

| Operation | Method | Path | Query / body | Use |
| --- | --- | --- | --- | --- |
| Get MR | GET | `projects/{id}/merge_requests/{iid}` | — | Context |
| MR diffs | GET | `projects/{id}/merge_requests/{iid}/diffs` | paginated | Changed files list |

### `GitLabHookAdmin` (reconcile)

| Operation | Method | Path | Query / body | Use |
| --- | --- | --- | --- | --- |
| List member projects | GET | `projects` | `membership=true`, `min_access_level`, `archived=false`, `simple=true` | reconcile |
| List hooks | GET | `projects/{id}/hooks` | — | reconcile (Maintainer) |
| Create hook | POST | `projects/{id}/hooks` | hook body | reconcile (Maintainer) |
| Update hook | PUT | `projects/{id}/hooks/{hook_id}` | hook body | reconcile (Maintainer) |
| Delete hook | DELETE | `projects/{id}/hooks/{hook_id}` | — | reconcile (Maintainer) |

### `GitLabCiReader` (`VcsCiReader`)

| Operation | Method | Path | Use |
| --- | --- | --- | --- |
| Get MR | GET | `projects/{id}/merge_requests/{iid}` | description, SHA, state, draft, `head_pipeline`, `detailed_merge_status`, `has_conflicts` |
| MR pipelines | GET | `projects/{id}/merge_requests/{iid}/pipelines` | fallback: pick the newest by `sha` |
| Pipeline jobs | GET | `projects/{id}/pipelines/{pipelineId}/jobs` | `id`, `when`, `allow_failure`, `status` |
| Trigger jobs | GET | `projects/{id}/pipelines/{pipelineId}/bridges` | downstream checks on non-successful, non-skipped pipelines |
| Job trace | GET | `projects/{id}/jobs/{jobId}/trace` | raw log; only when red |

`{id}` — numeric ID or URL-encoded path (`group/sub/project`).

**Not via REST:** the unified diff for the engine is a local `git diff target...source` after checkout.

**MR fields:** `title`, `description`, `source_branch`, `target_branch`, `sha` / `diff_refs.head_sha`, `draft`, `state`.

**Diff entry:** `new_path`, `old_path`, `new_file`, `renamed_file`, `deleted_file`, `diff`, `collapsed`, `too_large`.

### `GitLabWriter` (`VcsWriter`, phase 2)

| Operation | Method | Path |
| --- | --- | --- |
| List notes | GET | `projects/{id}/merge_requests/{iid}/notes` |
| Create note | POST | `projects/{id}/merge_requests/{iid}/notes` — `{ body }` |
| Update note | PUT | `projects/{id}/merge_requests/{iid}/notes/{noteId}` — `{ body }` |
| Delete a temporary bot wait note without replies | DELETE | `projects/{id}/merge_requests/{iid}/notes/{noteId}` — [conflict cleanup](../04-architecture/presence-and-ci-wait.md#conflicts-before-dispatch) |
| List discussions | GET | `projects/{id}/merge_requests/{iid}/discussions` |
| Get discussion | GET | `projects/{id}/merge_requests/{iid}/discussions/{discussionId}` — assistant: thread context |
| Add discussion note | POST | `projects/{id}/merge_requests/{iid}/discussions/{discussionId}/notes` — `{ body }` — assistant reply |
| Create discussion | POST | `projects/{id}/merge_requests/{iid}/discussions` — `{ body, position? }` |
| Resolve discussion | PUT | `projects/{id}/merge_requests/{iid}/discussions/{id}` — query `resolved` |
| Approve MR | POST | `projects/{id}/merge_requests/{iid}/approve` — `{ sha }` |
| Unapprove MR | POST | `projects/{id}/merge_requests/{iid}/unapprove` |
| Update MR description | PUT | `projects/{id}/merge_requests/{iid}` — `{ description }` — ChatOps rewrite-description |

**Inline `position` (→ GitLab snake_case):** `position_type: 'text'`, `base_sha`, `start_sha`, `head_sha`, `new_path`, optional `old_path`, `new_line`, `old_line`.

`MIRA_PUBLISHER=gitlab` enables live publication. `LogPublisher` is the dry-run default.

**Optional (`GitLabReader`):** `GET /user` — the token username (bot account)
to skip the bot's own notes in the Note Hook.

---

## Task tracker

Mira does not call a task tracker.

---

## Model providers

The worker calls models through SDK adapters in `src/adapters/llm/` (`openai`, `anthropic`, `cursor`, `opencode`) or the generic `cli` engine. The core image does not hold the model key. SDK engines take `WORKER_LLM_API_KEY` or `WORKER_LLM_API_KEY_FILE`. `cli` may start without that key when the pack omits `keyEnv`. See [worker-layer.md](../04-architecture/worker-layer.md).

---

## MCP tools

Optional. MCP servers are declared per harness pack ([harness.md](./harness.md#mcp-servers-mcp)). The chat engine exposes them as function tools; `McpToolCatalog` (`src/adapters/tools/mcp/`) performs the calls. A pack with no servers sends no tools.

---

## See also

- [ports.md](./ports.md)
- [cli.md](./cli.md)
- [finding-schema.md](./finding-schema.md)
- [../05-operations/security.md](../05-operations/security.md)
