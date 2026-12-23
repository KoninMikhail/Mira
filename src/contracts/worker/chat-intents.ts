/** The classifier never supplies GitLab targets, tool arguments or credentials. */
export const CHAT_INTENTS = [
  'review',
  'full_review',
  'describe',
  'ignore',
  'unignore',
  'status',
  'pipeline_status',
  'help',
  'check_fix',
  'explain',
  'suggest',
  'conversation',
] as const;

export type ChatIntent = (typeof CHAT_INTENTS)[number];
export function isAnswerIntent(intent: ChatIntent): boolean {
  return ['conversation', 'explain', 'suggest', 'check_fix'].includes(intent);
}
export const CHAT_CONTEXTS = ['mr', 'finding', 'summary', 'thread'] as const;
export type ChatContext = (typeof CHAT_CONTEXTS)[number];
export interface IntentRouting {
  context: ChatContext;
  examples: Array<{ phrase: string; intent: ChatIntent }>;
}
export interface IntentDecision {
  intent: ChatIntent;
  mode: 'run' | 'ask';
}
