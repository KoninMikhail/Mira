/** Derive a stable, filesystem-safe cache key from a clone URL without credentials. */
export function mirrorKey(repoUrl: string): string {
  const url = new URL(repoUrl);
  const raw = url.host + url.pathname;
  const normalized = raw.replace(/^\/+/, '').replaceAll(/[^A-Za-z0-9._-]+/g, '-');
  return normalized.replace(/\.git$/i, '');
}
