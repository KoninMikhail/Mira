/** Conversational assistant orchestration (Note Hook path). */
export { DESCRIPTION_UPDATED_REPLY, handleMrNote, handleIntentResult } from './handle-note.ts';
export type { HandleMrNoteDeps, HandleMrNoteLogger, IncomingMrNote } from './handle-note.ts';
export { threadMessages } from './thread-messages.ts';
export { postChatStatus, updateChatStatus } from './write-chat-status.ts';
