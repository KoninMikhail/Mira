/** Normalized GitLab webhook payloads. */

/** Normalized Merge Request Hook payload. */
export interface MrWebhookEvent {
  kind: 'mr';
  projectId: string;
  mrIid: number;
  headSha: string;
  action: string;
  isDraft: boolean;
  /** Draft → ready transition on this update. */
  draftTransition: boolean;
  /** New commits pushed (`oldrev` present on the hook). */
  hasNewCommits: boolean;
}

/** Normalized Note Hook payload for MR comments. */
export interface NoteWebhookEvent {
  kind: 'note';
  projectId: string;
  mrIid: number;
  headSha: string;
  body: string;
  /** GitLab note action; `create` when the payload omits it. */
  action: string;
  /** GitLab system notes (state changes); never a human talking to Mira. */
  system: boolean;
  /** GitLab note id, when present. */
  noteId?: number;
  /** Discussion thread id, when present — required to reply in-thread. */
  discussionId?: string;
  author?: string;
}

export interface PipelineWebhookEvent {
  kind: 'pipeline';
  projectId: string;
  mrIid?: number;
  headSha: string;
}

export type WebhookEvent = MrWebhookEvent | NoteWebhookEvent | PipelineWebhookEvent;
