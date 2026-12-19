# Observability

Mira runs autonomously and non-interactively — observability is needed to answer: **what the bot did on an MR, why, how long it took, and where the error is**.

**Implemented (phases 0–1):** structured JSON logs on stdout, automatic redaction, an in-memory metrics registry with `snapshot()`.

**Planned:** Prometheus export, OpenTelemetry traces, dashboards, alerting, product metrics (accepted/dismissed findings).

---

## 1. Correlation

Cross-cutting fields that tie together the events of one review:

| Field | Source | Status |
| --- | --- | --- |
| `project_id`, `mr_iid`, `head_sha` | `ReviewJob` | **logged** |
| `service`, `role` | base logger (`main.ts`) | **logged** |
| `dry_run: true` | `LogPublisher` child logger | **logged** |
| `review_id` | domain (plan) | — |
| `run_id`, `agent_id` | Cursor CLI/SDK | **plan** — immediately after the engine starts |
| `model`, `prompt_version` | policy / constants | partial (`prompt_version` in the idempotency key) |

Recommendation for an investigation: filter logs by `project_id` + `mr_iid` + `head_sha`, or by the messages `review.done` / `review.summary`.

---

## 2. Structured logs

### 2.1. Format

The module `src/observability/logger.ts` writes one JSON line per event to stdout:

```json
{
  "ts": "2026-06-21T12:00:00.000Z",
  "level": "info",
  "msg": "review.done",
  "service": "mira",
  "role": "worker",
  "project_id": "group/sub/project-a",
  "mr_iid": 42,
  "head_sha": "a1b2c3d",
  "verdict": "issues",
  "findings": 3,
  "units": 1
}
```

API:

- levels: `debug`, `info`, `warn`, `error`;
- `logger.child({ ... })` — adds correlation fields (used in `LogPublisher`);
- every line passes through `redact()` before it is written.

### 2.2. Key messages (implemented)

| `msg` | Component | When |
| --- | --- | --- |
| `healthz.listening` | `main.ts` | HTTP health start |
| `worker.start` | `main.ts` | Worker start (`concurrency`) |
| `harness.loaded` | worker | info: `dir`, `default`, `packs`, `models`, `engine` |
| `mcp.tools` | worker | info: `pack`, `count`, `tools` |
| `review.harness` | core | info: `command_id`, `model`, `harness_revision` |
| `review.skip.seen` | pipeline | Idempotency — already processed (auto-trigger) |
| `review.rereview` | pipeline | `@mira review` / CLI — a repeat on a key already recorded |
| `review.presence` | pipeline | Pre-review ack (`kind`: wait/green/red/none/timeout/rereview) |
| `review.ci.wait` | pipeline | Required CI is still running — the job is deferred |
| `review.ci.error` | pipeline | CI read error — review without a wait |
| `review.empty` | pipeline | No reviewable diff |
| `review.unit.error` | pipeline | Engine error on a unit |
| `review.normalized` | pipeline | After normalize (`units`, `dropped`) |
| `review.done` | pipeline | Successful completion |
| `review.summary` | LogPublisher | Dry-run summary (`verdict`, `by_severity`) |
| `review.finding` | LogPublisher | Each finding |
| `review.degraded` | LogPublisher | Aggregation degradations |
| `worker.error` | orchestrator | Background-loop errors |
| `shutdown.signal` / `shutdown.complete` | `main.ts` | Graceful shutdown |
| `hooks.reconcile.start` | `main.ts` | info; `url`, `interval_ms` (once) |
| `hooks.reconcile` | `core/onboarding` | info; `projects`, `created`, `updated`, `deleted`, `unchanged`, `failed` (once per pass) |
| `hooks.reconcile.list_failed` | `core/onboarding` | warn; `error` (project listing failed; pass aborted, membership kept) |
| `hooks.reconcile.project_failed` | `core/onboarding` | warn; `project` (path), `error` |
| `hooks.reconcile.failed` | `core/onboarding` | error; `message` (unexpected throw from a pass; the loop continues) |
| `webhook.orphan` | `api/server.ts` | info; `project`, `kind` |

**Plan (from the design):** `trigger.received`, `job.enqueued`, `context.built`, `workspace.prepared`, `engine.start`, `engine.done`, `publish.done`, `job.failed`, `job.retry`.

### 2.3. Redaction

`src/observability/redact.ts` — deep-clone masking:

| Data type | Behavior |
| --- | --- |
| Fields `*token*`, `*apikey*`, `authorization` | `***` |
| OAuth2 in a URL | `oauth2:***@` |
| Strings ≥32 characters that look like secrets | `***` |
| Fields `diff`, `prompt` | `<diff N bytes>` / `<prompt N bytes>` |

**Do not log** full diffs and file contents — volume and confidentiality.

---

## 3. Metrics

### 3.1. In-memory registry (implemented)

The module `src/observability/metrics.ts` holds synchronous counters and histograms in the process. Export is the `snapshot()` method:

```typescript
interface MetricsSnapshot {
  counters: CounterSnapshot[];    // name, labels, value
  histograms: HistogramSnapshot[]; // name, labels, count, sum, min, max
}
```

Names (`METRIC_NAMES`):

| Name | Type | Wired in the MVP |
| --- | --- | --- |
| `reviews_total` | counter | `main.ts` → `onReviewStart` |
| `review_duration_seconds` | histogram | `main.ts` → `onReviewDone` |
| `engine_errors_total` | counter | `main.ts` → `onEngineError` |
| `review_units_total` | counter | `main.ts` → `onReviewDone` (unit count) |
| `tokens_used_total` | counter | **declared**, wiring is a **plan** |

**Plan:** HTTP `/metrics` (Prometheus), labels `{trigger, result}`, queue depth, token cost.

### 3.2. Operational metrics (target set)

| Metric | Type | Why | Status |
| --- | --- | --- | --- |
| `reviews_total{trigger,result}` | counter | Volume and successes/errors | partial |
| `review_duration_seconds` | histogram | End-to-end latency | **yes** |
| `engine_duration_seconds` | histogram | Agent time | plan |
| `queue_depth` / `queue_wait_seconds` | gauge/histogram | Overload | plan |
| `engine_errors_total` | counter | Engine errors | **yes** |
| `retries_total` / `deadletter_total` | counter | Retry health | plan |
| `tokens_used_total` | counter | Cursor cost | plan |
| `review_units_total` | counter | MR decomposition | **yes** |
| `workspace_disk_bytes` | gauge | `/work` capacity | plan |

### 3.3. Product metrics (future)

| Metric | Why |
| --- | --- |
| `findings_total{severity,category}` | Finding profile |
| `findings_accepted` / `findings_dismissed` | Usefulness |
| `false_positive_rate` | Quality (from `@mira ignore`, resolves) |
| `duplicate_comments` | Publish-idempotency control |

A feedback signal from developers is an input for tuning strictness and the prompt.

---

## 4. Tracing (plan)

An OpenTelemetry trace on `review_id` with spans:

`context build → workspace → engine → publish`

Useful for finding "where time is spent" on slow MRs.

---

## 5. Audit

### 5.1. Logs (phase 0–1)

`LogPublisher` writes the full dry-run report:

- `review.summary` — verdict, counts by severity;
- `review.finding` — each finding with path, severity, message;
- `review.degraded` — if some units failed.

This makes it possible to reproduce **what** the bot would have published, without writing to the MR.

### 5.2. State store (phase 0–1)

SQLite (`SqliteStateStore`) stores idempotency: which `ReviewKey` (`head_sha` + `prompt_version` + `partition_version`) was already processed, and the result.

### 5.3. Publishing (phase 2+)

Plan: an immutable record of "what was published" — finding fingerprint, GitLab discussion ids, `model`, `prompt_version`.

See also [security.md](./security.md) §8.

---

## 6. Alerting (plan)

| Condition | Action |
| --- | --- |
| `engine_errors_total` rising | An auth / network / Cursor API problem |
| `deadletter_total` grows | Tasks are not being processed |
| `queue_wait_seconds` above the threshold | Not enough workers |
| `reviews_total{result=ok}` → 0 | The service is "silent" (no webhook events / no access 🔑P2) |
| `duplicate_comments > 0` | An idempotency regression |
| `/healthz` unavailable | The container is down |
| GitLab / model API unavailable | readiness check (plan) |

Integration — Prometheus Alertmanager, Grafana OnCall, or corporate monitoring.

---

## 7. Dashboards (plan)

A minimal set of panels:

1. **Flow:** reviews/min, latency p50/p95.
2. **Health:** `engine_errors_total`, retries, healthz uptime.
3. **Cost:** `tokens_used_total` by project.
4. **Usefulness:** findings by severity, accepted vs dismissed.

Until Prometheus exists, grep/ELK/Loki over the JSON logs and a periodic `metrics.snapshot()` (once a debug endpoint is added) are enough.

---

## 8. Log collection in prod

```mermaid
flowchart LR
    MIRA[mira container] -->|stdout JSON| DRIVER[Docker logging driver]
    DRIVER --> AGENT[Fluent Bit / Vector / Filebeat]
    AGENT --> STORE[Loki / ELK / OpenSearch]
    STORE --> UI[Grafana / Kibana]
```

Recommendations:

- do not turn debug on in prod unless it is needed;
- rotation on the agent or driver side;
- keep the fields `ts`, `level`, `msg`, `project_id`, `mr_iid`, `head_sha`.

---

## 9. Local debugging

- A local role: `ROLE=worker npm run start:ts` — the same logs and redaction ([cli.md](../03-reference/cli.md)).
- Tests: `src/observability/observability.test.ts` — redaction and the metrics snapshot.

---

## See also

- [deployment.md](./deployment.md) — healthcheck, docker logging
- [security.md](./security.md) — what not to log
- [environment.md](../03-reference/environment.md) — `HEALTH_PORT`, `ROLE`
