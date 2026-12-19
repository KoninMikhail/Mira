/** MR and file placeholders shared by review and assistant prompts. */
import type { ChangedFile } from '../../contracts/worker/index.ts';
import type { PromptMrView } from './types.ts';

export function mrValues(
  mr: PromptMrView,
  ignoredGlobs: readonly string[],
): Record<string, string> {
  return {
    'mr.title': mr.title,
    'mr.description': mr.description,
    'mr.iid': String(mr.mrIid),
    'mr.source_branch': mr.sourceBranch,
    'mr.target_branch': mr.targetBranch,
    'mr.sha': mr.headSha,
    'mr.base_sha': mr.baseSha,
    changed_files: renderChangedFiles(mr.changedFiles),
    ignored_globs: ignoredGlobs.join(', '),
  };
}

function renderChangedFiles(files: ChangedFile[]): string {
  if (files.length === 0)
    return '(none)';

  return files
    .map((file) => {
      const flags: string[] = [];

      if (file.isNew)
        flags.push('new');

      if (file.isDeleted)
        flags.push('deleted');

      if (file.oldPath !== undefined)
        flags.push(`renamed from ${file.oldPath}`);

      if (file.isBinary)
        flags.push('binary');

      const suffix = flags.length > 0
        ? ` [${flags.join(', ')}]`
        : '';
      return `- ${file.path}${suffix}`;
    })
    .join('\n');
}
