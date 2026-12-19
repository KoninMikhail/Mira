/**
 * Describe command handler. Returns the rewritten MR description.
 * Core posts the confirmation note; this handler never writes to GitLab.
 */
import type { DescribeOutput } from '../../../contracts/worker/index.ts';
import { isPresent } from '../../../shared/lib/guards/index.ts';
import { HandlerFailure, type HandlerOutput, type KindHandler } from '../../runtime/index.ts';
import { runAssistant } from '../run-assistant.ts';
import { unwrapDescription } from './unwrap-description.ts';

export function createDescribeHandler(): KindHandler<'describe'> {
  return {
    kind: 'describe',
    needsWorkspace: true,
    async handle(ctx): Promise<HandlerOutput<DescribeOutput>> {
      const { payload } = ctx.command;
      const result = await runAssistant(
        ctx,
        {
          chatKind: 'rewrite-description',
          userMessage: payload.request.body,
          thread: payload.thread,
        },
        '',
      );

      if (result.text === '')
        throw new HandlerFailure({
          class: 'permanent',
          code: 'output',
          message: 'LLM assistant reply was empty',
        });

      const description = unwrapDescription(result.text);

      if (description === '')
        throw new HandlerFailure({
          class: 'permanent',
          code: 'output',
          message: 'rewritten description was empty',
        });

      const returned: HandlerOutput<DescribeOutput> = {
        output: { description },
        degradations: [],
        harnessRevision: result.harnessRevision,
      };

      if (isPresent(result.usage))
        returned.usage = result.usage;

      return returned;
    },
  };
}
