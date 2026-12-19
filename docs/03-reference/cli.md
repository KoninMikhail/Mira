# CLI and entrypoints

## npm scripts

| Script | Command | Purpose |
| --- | --- | --- |
| `start:ts` | `node src/entrypoints/main.ts` | Service (composition root). `ROLE` is required |
| `start` | `node dist/entrypoints/main.js` | Production build |

---

## `main.ts` — service entrypoint

File: `src/entrypoints/main.ts`.

| Env `ROLE` | Components |
| --- | --- |
| `orchestrator` | queue consume, dispatch, publish |
| `api` | `GET /healthz`, `/admin/secrets`, webhook |

`ROLE=worker` is rejected. The model worker is `src/entrypoints/worker/main.ts` on the worker image.

**Wiring (core):**

| Dependency | Implementation |
| --- | --- |
| VCS read / list | `GitLabReader` |
| Queue | `RabbitQueue` |
| State | `SqliteStateStore` or Postgres |
| Model | not in core; the worker calls `src/adapters/llm/` |
| Publisher | `LogPublisher` or `GitLabPublisher` |

**Idempotency versions:** `promptVersion: review.v4`, `partitionVersion: single.v1`.

**Signals:** `SIGINT` / `SIGTERM` → abort + `queue.close()` + `store.close()`.

---

## Model worker

File: `src/entrypoints/worker/main.ts`. Checkout is `src/adapters/workspace/git/`. Model calls are SDK adapters in `src/adapters/llm/`. Core does not start a local agent binary. Layout — [worker-layer.md](../04-architecture/worker-layer.md).

---

## See also

- [environment.md](./environment.md)
- [integrations-api.md](./integrations-api.md)
