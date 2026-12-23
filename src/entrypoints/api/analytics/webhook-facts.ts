import type { PilotEvent } from '../../../core/analytics/types.ts';
import { classifyNote } from '../../../core/chatops/index.ts';
import { isRecord } from '../../../shared/lib/guards/index.ts';
import type { WebhookEvent } from '../webhook-event.ts';

function id(value: unknown): string | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    ? String(value)
    : undefined;
}

/** GitLab user IDs, not commit authorship or mutable usernames, determine attribution. */
export function webhookFacts(
  event: WebhookEvent,
  payload: unknown,
  eligible: boolean,
  bot: string | undefined,
  now: Date,
): PilotEvent[] {
  if (event.kind === 'pipeline' || !isRecord(payload))
    return [];
  const attrs = payload['object_attributes'];
  if (!isRecord(attrs))
    return [];
  const user = payload['user'];
  const mr = event.kind === 'mr'
    ? attrs
    : payload['merge_request'];
  const owner = isRecord(mr)
    ? id(mr['author_id'])
    : undefined;
  const time = event.kind === 'note'
    ? attrs['created_at']
    : attrs['updated_at'];
  const ts = typeof time === 'string'
    ? Date.parse(time)
    : NaN;
  const at = Number.isFinite(ts)
    ? new Date(ts).toISOString()
    : now.toISOString();
  const facts: PilotEvent[] = owner
    ? [{ kind: 'owner', key: 'owner', actor: owner, at }]
    : [];
  const username = isRecord(user) && typeof user['username'] === 'string'
    ? user['username']
    : '';
  const isBot =
    (isRecord(user) && user['bot'] === true)
    || (!!bot && username.toLowerCase() === bot.toLowerCase());
  const actor = isRecord(user) && !isBot
    ? id(user['id'])
    : undefined;
  const who = actor
    ? { actor, name: username }
    : {};
  if (event.kind === 'mr') {
    if (eligible)
      facts.push({ kind: 'eligible', key: event.headSha, at });
    if (event.hasNewCommits && event.action === 'update' && !isBot)
      facts.push({ kind: 'push', key: event.headSha, ...who, at });
    if (event.action === 'close' || event.action === 'merge')
      facts.push({ kind: 'closed', key: `${event.action}:${at}`, at });
  } else if (
    actor
    && event.noteId
    && classifyNote({ ...event, ...(bot && { botUsername: bot }) }).kind !== 'skip'
  )
    facts.push({ kind: 'call', key: String(event.noteId), ...who, at });

  return facts;
}
