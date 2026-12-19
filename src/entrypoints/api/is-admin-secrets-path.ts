export function isAdminSecretsPath(url: string | undefined): boolean {
  if (url === undefined)
    return false;

  const path = url.split('?')[0];
  return path === '/admin/secrets' || path === '/admin/secrets/reload';
}
