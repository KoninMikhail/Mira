# Performance and scaling (RabbitMQ, Postgres, checkout cache)

How to speed up Mira Review Bot under load. The queue is always RabbitMQ
(`RABBIT_URL`). Postgres and the checkout cache are optional and are turned on
by environment variables; core code does not change (hexagon: adapters behind
existing ports).

> What is what: the ENV reference — [`environment.md`](../03-reference/environment.md);
> port architecture — [`overview`](../04-architecture/overview.md); the pipeline —
> [`review-pipeline.md`](../04-architecture/review-pipeline.md).

## First — where it is "tight"

The cost of one review is almost entirely the model call (minutes). Therefore:

- **RabbitMQ does NOT speed up a single review** — it gives **throughput**: several
  worker processes pull from one queue and review different MRs in parallel. The
  worker acknowledges a job only after the review handler returns.
- **The checkout cache** is the only direct time win on every review
  (reusing git objects instead of a full clone).

Recommended adoption order: first the **checkout cache** (no extra service
beyond RabbitMQ), then **Postgres** — when a single SQLite writer is the limit.

---

## 1. Checkout cache (`MIRA_CHECKOUT=mirror`)

Instead of a fresh `git clone` on every job, a persistent bare "mirror"
of objects is kept; the ephemeral workspace is cloned with `--reference` and reuses the objects.
Workspace cleanup does not change (a normal `rm`, no worktree accounting).

```bash
MIRA_CHECKOUT=mirror
# default: <WORKSPACE_ROOT|tmpdir>/mira-mirror-cache
MIRA_CHECKOUT_CACHE_DIR=/var/cache/mira/mirrors
```

- The cache directory must **survive restarts** (a persistent volume) — otherwise there is no win.
- With several worker pods the cache can sit on a shared volume (each repo is its own
  bare directory; the key is derived from the URL without the token).
- No external dependencies, only `git` and disk.

## 2. Distributed queue (`MIRA_QUEUE=rabbit`)

A shared RabbitMQ queue. Lets you run **several workers**
(processes/pods) on one queue. Dedup by `(project, mr, sha)` lives in Postgres
when `DATABASE_URL` is set, and in process memory otherwise.

```bash
MIRA_QUEUE=rabbit
RABBIT_URL=amqp://mira:mira@localhost:5672
MIRA_QUEUE_PREFIX=mira   # queue name: mira.review
DATABASE_URL=postgres://mira:mira@localhost:5432/mira
```

- Requires the **`amqplib`** package (`optionalDependencies`).
- `take` leaves the message unacked. The worker calls `ack` after a successful
  review and `nack` (no requeue) when the handler throws. A crash before ack
  returns the message to the queue.
- **Important:** at a scale of >1 worker, turn this on together with Postgres (see below) — SQLite
  is single-writer and will start locking under several processes. Postgres is also
  the shared dedup table (`mira_queue_pending`).

### Running several workers

The queue is shared, so the `worker` role can run in several instances:

```bash
ROLE=worker  MIRA_QUEUE=rabbit RABBIT_URL=... MIRA_STORE=postgres DATABASE_URL=... npm run start:ts
```

`MAX_CONCURRENCY` controls how many reviews run at once **inside one** process;
the number of `worker` processes is external horizontal scaling.

## 3. Postgres state store (`MIRA_STORE=postgres`)

For concurrent writes from several workers. Idempotency semantics are the same
as SQLite (`seen`/`record`, the ignore list); the schema is created automatically
(`CREATE TABLE IF NOT EXISTS`).

```bash
MIRA_STORE=postgres
DATABASE_URL=postgres://mira:mira@localhost:5432/mira   # or POSTGRES_URL
```

- Requires the **`pg`** package (`optionalDependencies`): `npm install pg`.
- Tables: `mr_review`, `finding_record`, `mr_ignore` (migration is lazy, on first
  access).

## Launch profiles

| Profile | ENV | When |
| --- | --- | --- |
| MVP (default) | — | pilot, low MR flow, one node |
| One node, faster | `MIRA_CHECKOUT=mirror` | the same node, less time on checkout |
| Horizontal scale | `MIRA_QUEUE=rabbit` + `MIRA_STORE=postgres` (+ mirror on a shared volume) | many MRs, several worker pods |

## Compatibility matrix / pitfalls

- `MIRA_QUEUE=rabbit` without `RABBIT_URL` → early fail at startup (intentional).
- `MIRA_QUEUE` other than `rabbit` → early fail.
- `MIRA_STORE=postgres` without `DATABASE_URL`/`POSTGRES_URL` → early fail.
- Several workers + `MIRA_STORE=sqlite` → write locks; use Postgres.
- `MIRA_CHECKOUT=mirror` with an ephemeral (non-persistent) cache directory → no win.
- `amqplib`/`pg` are not installed but the mode is on → a lazy-import error at startup;
  install the matching package.

## Check

```bash
npm run typecheck && npm run lint && npm test
```

Adapters are covered by unit tests with fakes (no real RabbitMQ/Postgres/git): see
`src/adapters/queue/rabbit/`, `src/adapters/store/postgres/`,
`src/adapters/workspace/git/git-workspace.test.ts`.
