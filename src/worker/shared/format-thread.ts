/** Same text as the legacy assistant thread block. */
import type { ThreadMessage } from '../../contracts/worker/index.ts';

export function formatThread(thread: readonly ThreadMessage[]): string {
  if (thread.length === 0)
    return '(empty — first message in this conversation)';

  return thread
    .map((message) => {
      const header =
        message.role === 'mira'
          ? '- **mira**'
          : `- **user (@${message.author ?? 'unknown'})**`;
      return `${header}\n${message.body}`;
    })
    .join('\n\n');
}
