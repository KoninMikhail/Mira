import { isPresent } from '../../../shared/lib/guards/index.ts';
import type { FakeReply } from '../contract/index.ts';
import type { AnthropicBlockFixture } from './anthropic-block-fixture.ts';
import type { MessageReplyOptions } from './message-reply-options.ts';

export function messageReply(
  content: string | AnthropicBlockFixture[],
  options?: MessageReplyOptions,
): FakeReply {
  const stopReason = options?.stopReason;
  const usage = options?.usage;
  return {
    status: 200,
    body: {
      id: 'msg_test',
      type: 'message',
      role: 'assistant',
      model: 'contract-model',
      content:
        typeof content === 'string'
          ? [{ type: 'text', text: content, citations: null }]
          : content,
      stop_reason: isPresent(stopReason)
        ? stopReason
        : 'end_turn',
      stop_sequence: null,
      stop_details: options?.stopDetails ?? null,
      container: null,
      diagnostics: null,
      usage: isPresent(usage)
        ? usage
        : { input_tokens: 1, output_tokens: 1 },
    },
  };
}
