import type { TriggerKind } from '../../contracts/worker/index.ts';
import type { ReviewJob } from '../../core/domain/index.ts';
import type { ProjectPolicy } from '../../core/policy/types.ts';
import type { MrWebhookEvent } from './webhook-event.ts';

/**
 * Map a parsed MR webhook to a {@link ReviewJob}, honoring `policy.reviewOn`.
 * Returns `undefined` when the event should be ignored.
 */
export function mrEventToJob(
  event: MrWebhookEvent,
  policy: ProjectPolicy,
  now: () => Date,
): ReviewJob | undefined {
  if (event.headSha === '')
    return undefined;

  const trigger = pickMrTrigger(event, policy.reviewOn);

  if (!trigger)
    return undefined;

  return {
    projectId: event.projectId,
    mrIid: event.mrIid,
    headSha: event.headSha,
    trigger,
    enqueuedAt: now().toISOString(),
  };
}

function pickMrTrigger(
  event: MrWebhookEvent,
  reviewOn: ProjectPolicy['reviewOn'],
): TriggerKind | undefined {
  switch (event.action) {
    case 'open': {
      if (!event.isDraft && reviewOn.open)
        return 'open';

      return undefined;
    }
    case 'reopen': {
      if (reviewOn.reopen)
        return 'reopen';

      return undefined;
    }
    case 'update': {
      if (event.draftTransition && reviewOn.ready)
        return 'ready';

      if (event.hasNewCommits && reviewOn.push)
        return 'push';

      return undefined;
    }
    default: {
      return undefined;
    }
  }
}
