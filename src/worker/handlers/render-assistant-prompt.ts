import { formatThread, mrValues, renderTemplate, type PromptMrView } from '../shared/index.ts';
import type { AssistantPromptInput } from './types.ts';

export function renderAssistantPrompt(
  template: string,
  view: PromptMrView,
  input: AssistantPromptInput,
  ignoredGlobs: readonly string[],
): string {
  return renderTemplate(template, {
    ...mrValues(view, ignoredGlobs),
    'chat.kind': input.chatKind,
    'chat.user_message': input.userMessage,
    'chat.thread': formatThread(input.thread),
  });
}
