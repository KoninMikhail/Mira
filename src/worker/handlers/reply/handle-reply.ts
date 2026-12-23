/**
 * Reply command handler. Returns the trimmed model text.
 * Core adds REPLY_MARKER and posts the note; this handler never writes to GitLab.
 */
import { isAnswerIntent, type ReplyOutput } from '../../../contracts/worker/index.ts';
import { isPresent } from '../../../shared/lib/guards/index.ts';
import { HandlerFailure, type HandlerOutput, type KindHandler } from '../../runtime/index.ts';
import { sumUsage } from '../../shared/index.ts';
import { runAssistant } from '../run-assistant.ts';
import { classifyRequest } from './classify-request.ts';
import { formatCiSection } from './format-ci-section.ts';

export function createReplyHandler(): KindHandler<'reply'> {
  return {
    kind: 'reply',
    needsWorkspace: true,
    async handle(ctx): Promise<HandlerOutput<ReplyOutput>> {
      const { payload } = ctx.command;
      const classification = await classifyRequest(ctx);
      const { decision } = classification;
      if (decision && !isAnswerIntent(decision.intent))
        return {
          // Older consumers only know body. Never claim that a tool already ran.
          output: { body: '`@mira help`', decision },
          degradations: [],
          harnessRevision: ctx.harness.revision,
          ...(classification.usage && { usage: classification.usage }),
        };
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
        output: { body: result.text, ...(decision && { decision }) },
        degradations: [],
        harnessRevision: result.harnessRevision,
      };

      const usage = sumUsage(classification.usage, result.usage);
      if (isPresent(usage))
        returned.usage = usage;

      return returned;
    },
  };
}
