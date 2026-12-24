import { mrValues, renderTemplate, type PromptMrView } from '../shared/index.ts';
import { formatDiscussion } from './format-discussion.ts';
import type { AssistantPromptInput } from './types.ts';

export function renderAssistantPrompt(
  template: string,
  view: PromptMrView,
  input: AssistantPromptInput,
  ignoredGlobs: readonly string[],
  diff = '',
): string {
  return renderTemplate(template, {
    ...mrValues(view, ignoredGlobs),
    'chat.kind': input.chatKind,
    'chat.user_message': input.userMessage,
    'chat.thread': formatDiscussion(input, diff, ignoredGlobs),
  });
}
