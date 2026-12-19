# Typed workers for Mira

> The **Layout and images** and **Worker** bullets are replaced by
> [worker-layer.md](../04-architecture/worker-layer.md): the worker is a separate stateless layer
> (`src/worker/`) that gets full-context commands and returns results; `core` publishes.
> Route pools and the reliability goals below still apply.

## Decision

Mira remains one GitLab review bot with one review pipeline and one publisher. It runs that pipeline in separately deployable worker pools with four types: `grok`, `deepseek`, `opencode`, and `claude`. A project selects a pool, not a second reviewer. One request goes to one pool; there is no fan-out, voting, or automatic fallback across providers.

| Worker type | Execution path | Status |
| --- | --- | --- |
| `grok` | Grok through headless Cursor CLI | Selected; verify executable, authentication, and actual model ID in the deployment environment |
| `deepseek` | Direct DeepSeek API through the existing HTTP adapter if compatible | Proposed; verify the endpoint and response contract |
| `opencode` | Headless OpenCode with an explicit provider and model | Selected runtime; underlying provider and model are set on that worker |
| `claude` | Claude Code headless | Proposed; verify CLI access and authentication against the direct Anthropic API alternative |

A worker type and a model are different settings. For example, OpenCode configured with DeepSeek is still an `opencode` worker. The milestone proposes a named route per type with a configured model; a future need for two simultaneous model variants of one type can justify multiple named routes for that type. Do not silently reinterpret an existing project `model` as a route or send it to an unrelated provider.

## One pipeline, separate execution

- **API:** resolve the assigned route from deployment defaults and project policy before enqueueing. Queue messages are versioned, pin the route and model, and contain identifiers and request data, not provider credentials or a checkout. Retries keep the same route; a policy change affects new requests only.
- **Broker:** one durable queue per enabled route in the split deployment. Replicas of the same type share their queue. API does not need agent binaries or model credentials. RabbitMQ is the only producer-to-worker channel and Postgres the only store; there is no `all` or in-process mode. Local runs use the dev compose stack.
- **Layout and images:** the current layout — core and worker images, `src/adapters/llm/`, and the worker loop — is [worker-layer.md](../04-architecture/worker-layer.md).
- **Worker:** one configured provider per process. The worker image checks out the repo, partitions, renders the prompt, calls the model through `src/adapters/llm/`, aggregates, and normalizes. `core` keeps CI evidence and publishes. Only the worker image gets the model credentials. A child process gets an explicit environment and a read-only view of the checkout, without GitLab write credentials.
- **ChatOps and manual runs:** `@mira review` follows the same routing as automatic review. Assistant replies and description rewrites currently call the engine from API; move their model execution to typed jobs while keeping command semantics, thread replies, and dry-run behavior. The diagnostic CLI selects the same adapter explicitly. Non-model commands and operator MCP do not move into model workers.

## Reliability and migration

Keep the identity of a review independent of the worker type. Automatic duplicate events for the same review must not produce two canonical publications, even if the project route changes in between. An explicit rereview is a distinct request, but redelivery of that request is not. Record the route, effective model, adapter version, and attempt separately for diagnosis. Delay and bound retries for transient errors; a permanent error or exhausted retry budget yields a visible failure, never a successful review. Deferred CI work must survive a process restart. An old SHA must not overwrite the current MR review.

Roll out in dry-run first, then move projects deliberately. Handle outstanding legacy jobs explicitly: drain them or re-enqueue them on a chosen new route with deduplication, never interpret an old payload as a new route. The generic HTTP adapter takes an explicit API root. It is not a vendor gateway.

Provider/model quality comparisons, app-wide secret rotation redesign, and cross-provider fallback are outside this milestone. Exact CLI versions, egress, and capability differences must be verified before enabling a route; no capability is assumed to be portable. The [custom model MCP proposal](./custom-model-mcp.md) defines JSON registration and scoped tool use as a separate phase after cutover.
