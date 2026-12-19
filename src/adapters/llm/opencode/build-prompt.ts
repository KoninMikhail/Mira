import type { LlmTask } from '../../../worker/ports/llm.ts';
import { OPENCODE_JSON_INSTRUCTION } from './open-code-json-instruction.ts';

export function buildPrompt(task: Pick<LlmTask, 'messages' | 'output'>): string {
  const parts = task.messages.map((message) => {
    if (message.role === 'assistant')
      return `Earlier assistant reply:\n${message.content}`;
    return message.content;
  });
  if (task.output.type === 'json')
    parts.push(OPENCODE_JSON_INSTRUCTION);
  return parts.join('\n\n');
}
