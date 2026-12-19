# Phase 5 spec: auto-webhook reconcile

**Requirements:** HOOK-01 … HOOK-08, DOC-01 (new ADR and docs for this behavior) · **Depends on:** v1.0 · **Changes live behavior:** only when `MIRA_AUTO_WEBHOOK=true`

**How to execute:** read [PLAN-CONVENTIONS.md](../../../worker/PLAN-CONVENTIONS.md) once. For this phase, the **Interfaces** section below replaces `INTERFACES.md`: names, signatures, log events, and env names are exact. If a plan and this spec disagree, this spec wins. If something is not covered, stop and ask.

## Goal

When `MIRA_AUTO_WEBHOOK=true`, the `api` role runs a reconcile loop. Every interval it lists the projects where the bot is Maintainer or Owner and makes sure each has exactly one Mira project hook with the current secret. Events from projects where the bot is no longer a member are dropped at ingress. When the flag is off, nothing changes.

## Decisions taken in this spec

- **Reconcile runs in the `api` role.** `api` owns `/webhook` and needs the membership set in memory for orphan filtering. Prod and dev compose run one `api` replica.
- **Duplicates heal on the next pass.** Two concurrent passes may both create a hook. On every pass, if more than one hook has Mira's URL, the one with the lowest id is kept and the rest are deleted (Mira is still Maintainer there, so it can delete). This is how HOOK-04 is met; no lock.
- **Orphan = not a member at any access level.** Ingress drops events only when the project is absent from the list of projects where the bot has at least Guest access. A project where Mira is Developer with a hand-made hook keeps working.
- **Fail open before the first listing.** Until the first successful pass, `isMember` returns `undefined` and ingress accepts every event. A failed listing keeps the previous set.
- **Secret rewrite (HOOK-08).** GitLab never returns a hook token. The process keeps an in-memory set of project ids whose hook it wrote since the project entered the Maintainer set. A project not in that set gets a PUT with the token even when its hook looks right. Projects that leave the Maintainer set are removed from it. After a restart the set is empty, so every project gets one PUT.
- **Hook URL** is `MIRA_PUBLIC_URL` with trailing `/` removed, plus `/webhook`. Mira's hook is any hook whose `url` equals that string exactly.
- **Hook settings** sent on create and update: `url`, `token`, `merge_requests_events: true`, `note_events: true`, `push_events: false`, `enable_ssl_verification: true`. Other GitLab fields are not sent. A hook "looks right" when `merge_requests_events` and `note_events` are true, `push_events` is false, and `enable_ssl_verification` is true.
- **Archived projects are skipped**: every project listing sends `archived=false`.
- **Turning the feature off does not delete hooks.** A cleanup command is in Future.

## Interfaces

### Port (append to `src/core/ports/index.ts`)

```ts
/** GitLab access levels used by onboarding. */
export const GUEST_ACCESS = 10;
export const MAINTAINER_ACCESS = 40;

/** A project the bot can see. `path` is `path_with_namespace`, the key webhook events use. */
export interface ProjectRef {
  id: number;
  path: string;
}

/** A project webhook as GitLab lists it. GitLab never returns the token. */
export interface ProjectHook {
  id: number;
  url: string;
  mergeRequestsEvents: boolean;
  noteEvents: boolean;
  pushEvents: boolean;
  enableSslVerification: boolean;
}

/** What Mira writes into its own hook. */
export interface HookSpec {
  url: string;
  token: string;
}

/** Project webhook administration under the bot token. Hook calls need Maintainer. */
export interface ProjectHookAdmin {
  /** Non-archived projects where the bot has at least `minAccessLevel`. */
  listProjects(minAccessLevel: number): Promise<ProjectRef[]>;
  listHooks(projectId: number): Promise<ProjectHook[]>;
  createHook(projectId: number, spec: HookSpec): Promise<void>;
  updateHook(projectId: number, hookId: number, spec: HookSpec): Promise<void>;
  deleteHook(projectId: number, hookId: number): Promise<void>;
}
```

### Core module `src/core/onboarding/`

| File | Exports |
| --- | --- |
| `decide-hook.ts` | `type HookAction`, `interface HookDecisionInput`, `function decideHookActions(input: HookDecisionInput): HookAction[]` |
| `membership.ts` | `class MembershipCache` with `replace(projects: readonly ProjectRef[]): void` and `isMember(projectKey: string): boolean \| undefined` |
| `reconcile.ts` | `interface ReconcileCounts`, `interface ReconcileState`, `interface ReconcileDeps`, `function reconcileOnce(deps: ReconcileDeps): Promise<ReconcileCounts \| undefined>` |
| `run-reconcile.ts` | `function runHookReconciler(deps: ReconcileDeps & { intervalMs: number; signal: AbortSignal }): Promise<void>` |
| `index.ts` | re-exports all of the above |

```ts
export type HookAction =
  | { kind: 'create' }
  | { kind: 'update'; hookId: number }
  | { kind: 'delete'; hookId: number };

export interface HookDecisionInput {
  hooks: readonly ProjectHook[];
  /** Exact URL of Mira's hook. */
  url: string;
  /** True when this process already wrote the token since the project entered the Maintainer set. */
  synced: boolean;
}

export interface ReconcileCounts {
  projects: number;
  created: number;
  updated: number;
  deleted: number;
  unchanged: number;
  failed: number;
}

export interface ReconcileState {
  /** Project ids whose hook token this process wrote while they stayed in the Maintainer set. */
  synced: Set<number>;
}

export interface ReconcileDeps {
  admin: ProjectHookAdmin;
  spec: HookSpec;
  membership: MembershipCache;
  state: ReconcileState;
  logger: CoreLogger; // from src/core/dispatch/types.ts
}
```

### GitLab adapter

- `GitLabClient.delete(path: string, query?: Query): Promise<void>` in `src/adapters/vcs/gitlab/client.ts`.
- `class GitLabHookAdmin implements ProjectHookAdmin` in `src/adapters/vcs/gitlab/hooks.ts`, constructor `(client: GitLabClient)`, exported from `src/adapters/vcs/gitlab/index.ts`.

| Method | GitLab call |
| --- | --- |
| `listProjects(min)` | `getAll('projects', { membership: true, min_access_level: min, archived: false, simple: true })` → `{ id, path: path_with_namespace }` |
| `listHooks(id)` | `getAll('projects/<id>/hooks')` → snake_case to camelCase |
| `createHook(id, spec)` | `post('projects/<id>/hooks', body)` |
| `updateHook(id, hookId, spec)` | `put('projects/<id>/hooks/<hookId>', body)` |
| `deleteHook(id, hookId)` | `delete('projects/<id>/hooks/<hookId>')` |

`body` = `{ url, token, merge_requests_events: true, note_events: true, push_events: false, enable_ssl_verification: true }`.

### Config `src/config/auto-webhook.ts`

```ts
export interface AutoWebhookSettings {
  /** Full hook URL: MIRA_PUBLIC_URL without trailing slashes + '/webhook'. */
  hookUrl: string;
  intervalMs: number;
}

export const DEFAULT_HOOK_RECONCILE_MS = 300_000;

/** `undefined` when the feature is off. Throws `Error` on an invalid on-configuration. */
export function readAutoWebhookSettings(
  env: NodeJS.ProcessEnv,
  webhookSecret: string,
): AutoWebhookSettings | undefined;
```

| Env | Values | Rule |
| --- | --- | --- |
| `MIRA_AUTO_WEBHOOK` | unset, `''`, `false`, `0`, `off` → off; `true`, `1`, `on` → on (trimmed, case-insensitive) | any other value throws `MIRA_AUTO_WEBHOOK must be true or false, got "<raw>"` |
| `MIRA_PUBLIC_URL` | absolute `http:` or `https:` URL of the `api` service | required when on; missing or invalid throws `MIRA_AUTO_WEBHOOK=true requires MIRA_PUBLIC_URL (absolute http or https URL)` |
| `MIRA_HOOK_RECONCILE_MS` | positive integer | default `300000`; a missing or invalid value falls back to the default |
| `GITLAB_WEBHOOK_SECRET` | existing | when on and empty, throws `MIRA_AUTO_WEBHOOK=true requires GITLAB_WEBHOOK_SECRET` |

### Ingress

`CreateWebhookServerOptions` in `src/entrypoints/api/server.ts` gets an optional field:

```ts
/** Onboarding membership. `false` drops the event as an orphan; `undefined` accepts it. */
isMember?: (projectId: string) => boolean | undefined;
```

After the token check, JSON parse, and `parseWebhookEvent`, if `options.isMember?.(event.projectId) === false`, the server logs `webhook.orphan` with `{ project: event.projectId, kind: event.kind }` at info level, answers `204`, and does not enqueue or call `onNote`.

### Log events

| Event | Level | Fields |
| --- | --- | --- |
| `hooks.reconcile.start` | info | `url`, `interval_ms` (from `main.ts`, once) |
| `hooks.reconcile` | info | `projects`, `created`, `updated`, `deleted`, `unchanged`, `failed` (once per pass) |
| `hooks.reconcile.list_failed` | warn | `error` (project listing failed; pass aborted, membership kept) |
| `hooks.reconcile.project_failed` | warn | `project` (path), `error` |
| `hooks.reconcile.failed` | error | `message` (unexpected throw from a pass; the loop continues) |
| `webhook.orphan` | info | `project`, `kind` |

## File list

Added: `src/core/onboarding/{decide-hook,membership,reconcile,run-reconcile,index}.ts` with tests `decide-hook.test.ts`, `membership.test.ts`, `reconcile.test.ts`, `run-reconcile.test.ts`; `src/adapters/vcs/gitlab/hooks.ts` + `hooks.test.ts`; `src/config/auto-webhook.ts` + `auto-webhook.test.ts`; `src/adapters/vcs/gitlab/client.test.ts` (if absent); `.

Edited: `src/core/ports/index.ts`, `src/adapters/vcs/gitlab/client.ts`, `src/adapters/vcs/gitlab/index.ts`, `src/config/index.ts`, `src/entrypoints/api/server.ts`, `src/entrypoints/api/webhook.test.ts` (server tests live there), `src/entrypoints/main.ts`, `.env.example`, `scripts/app/gen-secrets.sh`, docs listed in 05-04.

## Out of scope

- Removing the poller or `discovery` (Phase 6).
- Deleting hooks when the feature is turned off, or after Mira loses access.
- Reviewing MRs that were already open when a project is onboarded.
- Any change to `review_on`, the queue, the worker, or the orchestrator.

## Acceptance

- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` exit 0.
- `rg -n "adapters/" src/core/onboarding` → no match (the core module imports only ports and core types).
- With `MIRA_AUTO_WEBHOOK` unset, `main.ts` constructs no `GitLabHookAdmin` and passes no `isMember` to the server (code review of the diff).
- Unit tests cover every rule in `decideHookActions`, the membership fail-open, the per-project failure isolation, the synced-set reset, and the ingress orphan drop.

## Plans

- [x] [05-01](./05-01-PLAN.md) — port, pure hook decision, membership cache, reconcile pass and loop in `src/core/onboarding`
- [x] [05-02](./05-02-PLAN.md) — `GitLabClient.delete` and the `GitLabHookAdmin` adapter
- [x] [05-03](./05-03-PLAN.md) — env config, ingress orphan filter, wiring in `main.ts`
- [x] [05-04](./05-04-PLAN.md) —, reference docs, env templates, memory bank, optional live check
