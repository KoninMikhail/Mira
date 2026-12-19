import type { ThreadMessage } from '../../contracts/worker/index.ts';

export interface AssistantPromptInput {
  chatKind: 'rewrite-description' | 'thread' | 'root';
  userMessage: string;
  thread: readonly ThreadMessage[];
}
