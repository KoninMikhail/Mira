/** CI failure lines shared by the review prompt and the reply handler. */
import type { CiContext } from '../../contracts/worker/index.ts';

export function ciFailuresText(ci: CiContext | undefined): string {
  if (!ci)
    return '(none)';

  if (ci.status !== 'red')
    return '(no failed required jobs)';

  if (ci.failures.length === 0)
    return '(required CI failed; job logs were not available)';

  return ci.failures
    .map((failure) => {
      const head = `- ${failure.jobName} (${failure.status})`;

      if (failure.excerpt === undefined || failure.excerpt === '')
        return head;

      return `${head}\n\`\`\`\n${failure.excerpt}\n\`\`\``;
    })
    .join('\n\n');
}
