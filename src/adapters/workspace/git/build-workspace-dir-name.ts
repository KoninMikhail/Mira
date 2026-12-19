export interface BuildWorkspaceDirNameOptions {
  projectId: string;
  mrIid: number;
  now: Date;
}

/** Stable, filesystem-safe name for one MR checkout under a shared root. */
export function buildWorkspaceDirName(options: BuildWorkspaceDirNameOptions): string {
  const slug = options.projectId.replaceAll(/[^\w.-]+/g, '-');
  return `mira-work-${slug}-mr${String(options.mrIid)}-${String(options.now.getTime())}`;
}
