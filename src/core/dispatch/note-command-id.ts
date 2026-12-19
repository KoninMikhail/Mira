import { isPresent } from '../../shared/lib/guards/index.ts';

export function noteCommandId(
  kind: 'describe' | 'reply',
  projectId: string,
  mrIid: number,
  noteId: number | undefined,
  now: Date,
): string {
  const prefix = `${kind}:${projectId}:${String(mrIid)}`;
  if (isPresent(noteId))
    return `${prefix}:note:${String(noteId)}`;
  return `${prefix}:at:${now.toISOString()}`;
}
