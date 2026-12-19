/**
 * Reply command handler. Returns the trimmed model text.
 * Core adds REPLY_MARKER and posts the note; this handler never writes to GitLab.
 */
import type { ReplyOutput } from '../../../contracts/worker/index.ts';
import { isPresent } from '../../../shared/lib/guards/index.ts';
import { HandlerFailure, type HandlerOutput, type KindHandler } from '../../runtime/index.ts';
import { runAssistant } from '../run-assistant.ts';
import { formatCiSection } from './format-ci-section.ts';

export function createReplyHandler(): KindHandler<'reply'> {
  return {
    kind: 'reply',
    needsWorkspace: true,
    async handle(ctx): Promise<HandlerOutput<ReplyOutput>> {
      const { payload } = ctx.command;
      const result = await runAssistant(
        ctx,
        {
          chatKind: payload.channel,
          userMessage: payload.question.body,
          thread: payload.thread,
        },
        formatCiSection(payload.ci),
      );

      if (result.text === '')
        throw new HandlerFailure({
          class: 'permanent',
          code: 'output',
          message: 'LLM assistant reply was empty',
        });

      const returned: HandlerOutput<ReplyOutput> = {
        output: { body: result.text },
        degradations: [],
        harnessRevision: result.harnessRevision,
      };

      if (isPresent(result.usage))
        returned.usage = result.usage;

      return returned;
    },
  };
}
