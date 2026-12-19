import { isPresent } from '../../../shared/lib/guards/index.ts';
import type { FakeReply } from './fake-reply.ts';

interface ToolCallSpec {
  id: string;
  name: string;
  arguments: string;
}

interface ChatReplyOptions {
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
  finishReason?: string;
  toolCalls?: ToolCallSpec[];
  refusal?: string;
}

function toolCallPayload(calls: readonly ToolCallSpec[]): Array<Record<string, unknown>> {
  return calls.map((call) => ({
    id: call.id,
    type: 'function',
    function: { name: call.name, arguments: call.arguments },
  }));
}

export function chatReply(content: string, options?: ChatReplyOptions): FakeReply {
  const message: Record<string, unknown> = {
    role: 'assistant',
    content,
    refusal: options?.refusal ?? null,
  };
  const toolCalls = options?.toolCalls;
  if (isPresent(toolCalls))
    message['tool_calls'] = toolCallPayload(toolCalls);
  const body: Record<string, unknown> = {
    id: 'cmpl-1',
    object: 'chat.completion',
    created: 0,
    model: 'm',
    choices: [
      {
        index: 0,
        finish_reason: options?.finishReason ?? 'stop',
        message,
      },
    ],
  };
  const usage = options?.usage;
  if (isPresent(usage))
    body['usage'] = usage;
  return { status: 200, body };
}
