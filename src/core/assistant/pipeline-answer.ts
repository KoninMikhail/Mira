import { readiness } from '../ci/index.ts';
import type { HandleMrNoteDeps, IncomingMrNote } from './handle-note.ts';

export async function pipelineAnswer(
  note: IncomingMrNote,
  deps: HandleMrNoteDeps,
): Promise<string> {
  const locale = deps.resolvePolicy(note.projectId).locale;
  const text = (key: string) => deps.translator.text(locale, 'publisher', `readiness.${key}`);
  if (!deps.ciReader)
    return text('ci.unknown');
  try {
    const snapshot = await deps.ciReader.getPresenceSnapshot(
      note.projectId,
      note.mrIid,
      note.headSha,
    );
    const state = readiness(snapshot);
    const lines = [text(`ci.${state.ci}`)];
    if (state.total)
      lines.push(
        deps.translator.text(locale, 'publisher', 'readiness.progress', {
          passed: state.passed,
          total: state.total,
        }),
      );
    const required = snapshot.jobs.filter(
      (job) =>
        !job.allowFailure
        && ['failed', 'running', 'pending', 'manual', 'canceled'].includes(job.status),
    );
    for (const job of required.slice(0, 8))
      lines.push(`- \`${job.name.replaceAll(/[\r\n`]/g, ' ').slice(0, 100)}\` — ${job.status}`);
    if (state.warnings)
      lines.push(
        deps.translator.text(locale, 'publisher', 'readiness.warnings', {
          warnings: state.warnings,
        }),
      );
    if (state.merge === 'conflict' || state.merge === 'need_rebase')
      lines.push(text(`merge.${state.merge}`));
    return lines.join('\n');
  } catch {
    return text('ci.unknown');
  }
}
