/**
 * Pure decision for one project's webhooks: which calls bring the project to
 * exactly one Mira hook with the current settings and token.
 */
import type { ProjectHook } from '../ports/index.ts';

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

function looksRight(hook: ProjectHook): boolean {
  return (
    hook.mergeRequestsEvents
    && hook.noteEvents
    && hook.pipelineEvents
    && !hook.pushEvents
    && hook.enableSslVerification
  );
}

export function decideHookActions(input: HookDecisionInput): HookAction[] {
  const mine = input.hooks.filter((hook) => hook.url === input.url).sort((a, b) => a.id - b.id);
  const [keep, ...extras] = mine;

  if (!keep)
    return [{ kind: 'create' }];

  const actions: HookAction[] = [];
  const needsUpdate = !input.synced || !looksRight(keep);

  if (needsUpdate)
    actions.push({ kind: 'update', hookId: keep.id });

  for (const extra of extras) actions.push({ kind: 'delete', hookId: extra.id });

  return actions;
}
