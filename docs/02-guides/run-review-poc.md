# Run a review

The manual CLI entrypoint has been removed. A review is enqueued by a webhook or by `@mira review`, and the worker runs it.

Start one process per role. `ROLE` is required (`api` or `orchestrator`),
and `RABBIT_URL` is required. See [local-development.md](./local-development.md)
and [environment.md](../03-reference/environment.md).
