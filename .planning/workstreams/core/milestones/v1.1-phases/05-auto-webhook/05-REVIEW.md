---
phase: 05-auto-webhook
reviewed: 2026-12-18T12:13:34Z
depth: standard
files_reviewed: 34
files_reviewed_list:
  - docs/03-reference/environment.md
  - docs/03-reference/ports.md
  - The decision record was removed when the ADR log was cleared on 2026-12-19.
  - docs/04-architecture/triggers.md
  - docs/05-operations/deployment.md
  - docs/05-operations/observability.md
  - docs/_ai/architecture.md
  - docs/_ai/codebase-map.md
  - docs/_ai/integrations.md
  - docs/_ai/tech-stack.md
  - scripts/app/gen-secrets.sh
  - src/adapters/vcs/gitlab/client.test.ts
  - src/adapters/vcs/gitlab/client.ts
  - src/adapters/vcs/gitlab/hooks.test.ts
  - src/adapters/vcs/gitlab/hooks.ts
  - src/adapters/vcs/gitlab/index.ts
  - src/config/auto-webhook.test.ts
  - src/config/auto-webhook.ts
  - src/config/index.ts
  - src/core/onboarding/decide-hook.ts
  - src/core/onboarding/decide-hook.test.ts
  - src/core/onboarding/index.ts
  - src/core/onboarding/membership.ts
  - src/core/onboarding/membership.test.ts
  - src/core/onboarding/reconcile.ts
  - src/core/onboarding/reconcile.test.ts
  - src/core/onboarding/run-reconcile.ts
  - src/core/onboarding/run-reconcile.test.ts
  - src/core/ports/index.ts
  - src/entrypoints/api/server.ts
  - src/entrypoints/api/webhook.test.ts
  - src/entrypoints/main.ts
  - .env.example
findings:
  critical: 0
  warning: 6
  info: 0
  total: 6
status: issues_found
---

# Phase 05-auto-webhook: Code Review Report

**Reviewed:** 2026-12-18T12:13:34Z
**Depth:** standard
**Files Reviewed:** 34
**Status:** issues_found

## Summary

Reviewed the auto-webhook reconcile loop, GitLab hook adapter, webhook orphan gate, and the docs that describe them. `core/onboarding` does not import adapters. The feature stays off unless `MIRA_AUTO_WEBHOOK` is `true`, `1`, or `on`, and the hook token is not written to logs on the success path.

The steady state (one exact URL, process just started, GitLab hook still executable) is consistent. The gaps are around URL identity, GitLab's auto-disable state, and a timer overflow that turns a long interval into a 1ms loop.

## Warnings

### WR-01: Hook URL is string-concatenated, so userinfo is stored and logged

**File:** `src/config/auto-webhook.ts:23-55`
**Issue:** `publicBase` checks the scheme with `URL`, then returns the raw string. The hook URL is `` `${base}/webhook` ``. A public URL with a query or fragment does not get `/webhook` on the path: `https://mira.example/app?x=1` becomes `https://mira.example/app?x=1/webhook`, and GitLab requests `https://mira.example/app`. The api server only accepts the path `/webhook`, so every delivery is 404 while reconcile treats the hook as correct. A URL with userinfo (`https://user:pass@host`) is copied into every Maintainer project's hook (visible to those maintainers) and logged at `hooks.reconcile.start` in `src/entrypoints/main.ts:235-237`. Log redaction only masks `oauth2:…@` URLs, not `user:pass@`.
**Fix:**

```typescript
function hookUrl(raw: string | undefined): string {
  const value = (raw ?? '').trim();
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    url = new URL('invalid://');
  }
  const httpScheme = url.protocol === 'http:' || url.protocol === 'https:';
  if (!httpScheme || url.username !== '' || url.password !== '')
    throw new Error(
      'MIRA_AUTO_WEBHOOK=true requires MIRA_PUBLIC_URL (absolute http or https URL, no userinfo)',
    );
  const path = url.pathname.replace(/\/+$/, '');
  url.pathname = `${path}/webhook`;
  url.search = '';
  url.hash = '';
  return url.toString();
}
```

### WR-02: A changed or near-identical URL leaves the previous hook in place

**File:** `src/core/onboarding/decide-hook.ts:27-30`
**Issue:** A hook is "Mira's" only when `hook.url === input.url`. Anything else is ignored, then a new hook is created. `decide-hook.test.ts` locks this in for a trailing slash. `docs/04-architecture/triggers.md` says the loop keeps exactly one Mira hook per project. After `MIRA_PUBLIC_URL` changes (http to https, host rename, default port, trailing slash), the old hook stays. If that URL still reaches this api, every merge request and note is reviewed twice. A trailing-slash URL is requested as `/webhook/`, the server answers 404 (`server.ts` compares the path to `/webhook`), and those failures count toward GitLab's permanent disable (see WR-04).
**Fix:** Compare a normalized URL (lowercase host, drop default ports, strip a trailing slash). Keep the last URL this process wrote in `ReconcileState` and delete hooks that match the previous URL when it changes. A host that this process has never written cannot be distinguished from a foreign hook; document that case instead of claiming exactly one hook after a rename.

### WR-03: `MIRA_HOOK_RECONCILE_MS` above 2^31-1 runs the loop every 1ms

**File:** `src/config/auto-webhook.ts:39-41`
**Issue:** `intervalMs` accepts any positive integer. `runHookReconciler` passes it to `setTimeout` (`src/core/onboarding/run-reconcile.ts:37`). Node clamps delays above `2147483647` to 1ms and emits `TimeoutOverflowWarning`. A value such as `3000000000` (extra zeros on the 5-minute default) lists every member project and every hook in a tight loop, then sleeps 1ms. That burns the GitLab rate limit. Once listing starts failing, membership is left unchanged and, if no pass has ever succeeded, the orphan gate stays fail-open.
**Fix:**

```typescript
const MAX_INTERVAL_MS = 2_147_483_647;

function intervalMs(raw: string | undefined): number {
  const value = Number(raw ?? DEFAULT_HOOK_RECONCILE_MS);
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_INTERVAL_MS)
    return DEFAULT_HOOK_RECONCILE_MS;
  return value;
}
```

Reject the value at startup instead of substituting the default if a silent fallback is unacceptable. `docs/03-reference/environment.md` currently states only the default.

### WR-04: A hook GitLab has disabled is reported unchanged and is never re-enabled

**File:** `src/adapters/vcs/gitlab/hooks.ts:52-61`
**Issue:** `listHooks` keeps event flags and SSL verification, and drops `alert_status` and `disabled_until`. `looksRight` in `decide-hook.ts:20-24` treats those flags as health. GitLab sets `alert_status` to `temporarily_disabled` after 4 consecutive non-2xx deliveries and to `disabled` after 40. Temporary disable retries on its own. Permanent disable does not. GitLab re-enables a disabled hook only when a test request returns 2xx (`POST /projects/:id/hooks/:hook_id/test/:trigger`), not when the hook is updated. After an outage long enough to reach 40 failures, reconcile counts the project as `unchanged` for the life of the process, and reviews stop. On GitLab 19+, `token_present: false` means the secret was cleared; `synced` still suppresses the token rewrite until restart, so those deliveries stay 401 and add to the same failure counter. The list response does not include the token value, so logging it is not required.
**Fix:** Map `alertStatus` and, when present, `tokenPresent`. Treat `alertStatus === 'disabled'` and `tokenPresent === false` as needing repair. Send the token via `updateHook` when the token is missing. Re-enable a `disabled` hook with one test call (`merge_requests_events`) after the api is up, and do not call it again every pass while the test itself is failing.

### WR-05: Invalid auto-webhook settings throw after Rabbit and Postgres are open, and the process does not exit

**File:** `src/entrypoints/main.ts:231`
**Issue:** `readAutoWebhookSettings` runs only after the store, the Rabbit queue, and the worker bridge exist. `MIRA_AUTO_WEBHOOK=yes`, a missing `MIRA_PUBLIC_URL`, or an empty `GITLAB_WEBHOOK_SECRET` throws there. `main().catch` (`main.ts:758-762`) writes `fatal` and sets `exitCode = 1` without closing those clients or calling `process.exit`. Open sockets keep the process alive, so the api never listens and a supervisor that restarts only on exit leaves the container up. `docs/03-reference/environment.md` says any other flag value fails startup.
**Fix:** Call `readAutoWebhookSettings(process.env, config.gitlab.webhookSecret)` immediately after `loadConfig()`, before `createStore`. No handles are open yet, so the existing `exitCode = 1` path can end the process.

### WR-06: A whitespace webhook secret satisfies the "secret required" check

**File:** `src/config/auto-webhook.ts:52-53`
**Issue:** The guard is `webhookSecret === ''`. `loadConfig` stores `GITLAB_WEBHOOK_SECRET` without trimming. A value of `" "` turns auto-webhook on and is written into every hook as the token. That misses the guarantee that the feature cannot run without a real shared secret. `verifyToken` only treats a truly empty string as "verification off".
**Fix:**

```typescript
if (webhookSecret.trim() === '')
  throw new Error('MIRA_AUTO_WEBHOOK=true requires GITLAB_WEBHOOK_SECRET');
```

Use the trimmed value as `HookSpec.token` and as the api server secret so the header and the hook match.

---

_Reviewed: 2026-12-18T12:13:34Z_
_Reviewer: Grok (gsd-code-reviewer)_
_Depth: standard_
