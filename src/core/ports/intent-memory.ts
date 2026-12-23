import type { ChatContext, ChatIntent } from '../../contracts/worker/index.ts';

export interface IntentExample {
  phrase: string;
  intent: ChatIntent;
  confirmed: number;
  rejected: number;
}

export interface IntentTurn {
  projectId: string;
  mrIid: number;
  discussionId: string;
  author: string;
  noteId: number;
  headSha: string;
}

export interface IntentProposal {
  context: ChatContext;
  intent: ChatIntent;
  phrase?: string;
  pending: boolean;
  fingerprint?: string;
  ackNoteId: number;
}

export interface IntentMemory {
  /** Advance once per addressed turn; old or replayed webhooks must not consume a prompt. */
  advance(turn: IntentTurn, now: Date): Promise<IntentProposal | 'duplicate' | undefined>;
  /** Only the most recent turn can publish a proposal. */
  propose(turn: IntentTurn, proposal: IntentProposal, expires: Date): Promise<boolean>;
  examples(projectId: string, context: ChatContext): Promise<IntentExample[]>;
  feedback(projectId: string, proposal: IntentProposal, accepted: boolean): Promise<void>;
}
