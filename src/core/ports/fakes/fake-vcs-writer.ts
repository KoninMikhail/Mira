import type { InlinePosition, MrDiscussion, MrNote, VcsWriter } from '../vcs/index.ts';

/**
 * In-memory `VcsWriter`: records notes/discussions per `(project, mr)` so
 * idempotent-publisher logic can be unit-tested without GitLab. Note ids and
 * discussion ids are assigned monotonically.
 */
export class FakeVcsWriter implements VcsWriter {
  private readonly notes = new Map<string, MrNote[]>();
  private readonly discussions = new Map<string, MrDiscussion[]>();
  /** Inline positions captured alongside each created discussion (by id). */
  readonly positions = new Map<string, InlinePosition>();
  /** Approve / unapprove calls in order (consultative MR approval signal). */
  readonly approvals: Array<{
    action: 'approve' | 'unapprove';
    projectId: string;
    mrIid: number;
    sha?: string;
  }> = [];
  /** If set, the next `approveMr` rejects with this error. */
  approveFail: Error | undefined;
  /** If set, the next `unapproveMr` rejects with this error. */
  unapproveFail: Error | undefined;
  /** If set, `createDiscussion` with a position rejects (inline fallback tests). */
  inlineFail: Error | undefined;
  /** MR description updates in order (ChatOps rewrite-description). */
  readonly mrDescriptions: Array<{ projectId: string; mrIid: number; description: string }> = [];
  private nextNoteId = 1;
  private nextDiscussionId = 1;

  private mrKey(projectId: string, mrIid: number): string {
    return `${projectId}\u0000${String(mrIid)}`;
  }

  /** Seed an existing note (e.g. a prior bot comment) for idempotency tests. */
  seedNote(projectId: string, mrIid: number, note: MrNote): void {
    const list = this.notes.get(this.mrKey(projectId, mrIid)) ?? [];
    list.push(note);
    this.notes.set(this.mrKey(projectId, mrIid), list);
    this.rememberNoteId(note.id);
  }

  /** Seed an existing discussion for idempotency tests. */
  seedDiscussion(projectId: string, mrIid: number, discussion: MrDiscussion): void {
    const list = this.discussions.get(this.mrKey(projectId, mrIid)) ?? [];
    list.push(discussion);
    this.discussions.set(this.mrKey(projectId, mrIid), list);
    for (const note of discussion.notes) this.rememberNoteId(note.id);
  }

  private rememberNoteId(id: number): void {
    if (id >= this.nextNoteId)
      this.nextNoteId = id + 1;
  }

  listNotes(projectId: string, mrIid: number): Promise<MrNote[]> {
    return Promise.resolve([...(this.notes.get(this.mrKey(projectId, mrIid)) ?? [])]);
  }

  createNote(projectId: string, mrIid: number, body: string): Promise<MrNote> {
    const note: MrNote = { id: this.nextNoteId++, body, system: false };
    this.seedNote(projectId, mrIid, note);
    return Promise.resolve(note);
  }

  updateNote(projectId: string, mrIid: number, noteId: number, body: string): Promise<MrNote> {
    const list = this.notes.get(this.mrKey(projectId, mrIid)) ?? [];
    const note = list.find((n) => n.id === noteId);

    if (!note)
      return Promise.reject(new Error(`note ${String(noteId)} not found`));

    note.body = body;
    return Promise.resolve(note);
  }

  async deleteNote(projectId: string, mrIid: number, noteId: number): Promise<void> {
    const key = this.mrKey(projectId, mrIid);
    const notes = this.notes.get(key) ?? [];
    this.notes.set(
      key,
      notes.filter((note) => note.id !== noteId),
    );
    const discussions = this.discussions.get(key) ?? [];
    this.discussions.set(
      key,
      discussions.filter((item) => item.notes[0]?.id !== noteId),
    );
  }

  listDiscussions(projectId: string, mrIid: number): Promise<MrDiscussion[]> {
    return Promise.resolve([...(this.discussions.get(this.mrKey(projectId, mrIid)) ?? [])]);
  }

  getDiscussion(projectId: string, mrIid: number, discussionId: string): Promise<MrDiscussion> {
    const list = this.discussions.get(this.mrKey(projectId, mrIid)) ?? [];
    const discussion = list.find((item) => item.id === discussionId);

    if (!discussion)
      return Promise.reject(new Error(`discussion ${discussionId} not found`));

    return Promise.resolve(discussion);
  }

  addDiscussionNote(
    projectId: string,
    mrIid: number,
    discussionId: string,
    body: string,
  ): Promise<MrNote> {
    const list = this.discussions.get(this.mrKey(projectId, mrIid)) ?? [];
    const discussion = list.find((item) => item.id === discussionId);

    if (!discussion)
      return Promise.reject(new Error(`discussion ${discussionId} not found`));

    const note: MrNote = { id: this.nextNoteId++, body, system: false };
    discussion.notes.push(note);
    this.seedNote(projectId, mrIid, note);
    return Promise.resolve(note);
  }

  createDiscussion(
    projectId: string,
    mrIid: number,
    body: string,
    position?: InlinePosition,
  ): Promise<MrDiscussion> {
    if (position && this.inlineFail)
      return Promise.reject(this.inlineFail);

    const id = `d${String(this.nextDiscussionId++)}`;
    const note: MrNote = { id: this.nextNoteId++, body, system: false };
    const discussion: MrDiscussion = {
      id,
      notes: [note],
      resolved: false,
      individualNote: false,
    };
    this.seedDiscussion(projectId, mrIid, discussion);

    if (position)
      this.positions.set(id, position);

    return Promise.resolve(discussion);
  }

  resolveDiscussion(
    projectId: string,
    mrIid: number,
    discussionId: string,
    resolved: boolean,
  ): Promise<void> {
    const list = this.discussions.get(this.mrKey(projectId, mrIid)) ?? [];
    const discussion = list.find((d) => d.id === discussionId);

    if (!discussion)
      return Promise.reject(new Error(`discussion ${discussionId} not found`));

    discussion.resolved = resolved;
    return Promise.resolve();
  }

  approveMr(projectId: string, mrIid: number, sha: string): Promise<void> {
    if (this.approveFail)
      return Promise.reject(this.approveFail);

    this.approvals.push({ action: 'approve', projectId, mrIid, sha });
    return Promise.resolve();
  }

  unapproveMr(projectId: string, mrIid: number): Promise<void> {
    if (this.unapproveFail)
      return Promise.reject(this.unapproveFail);

    this.approvals.push({ action: 'unapprove', projectId, mrIid });
    return Promise.resolve();
  }

  updateMrDescription(projectId: string, mrIid: number, description: string): Promise<void> {
    this.mrDescriptions.push({ projectId, mrIid, description });
    return Promise.resolve();
  }
}
