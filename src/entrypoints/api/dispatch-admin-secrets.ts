/** Admin HTTP helpers for live token rotation. Transport stays in {@link ./server.ts}. */
import type { AdminSecretsSurface } from './admin-secrets-surface.ts';
import { parseSecretPatch } from './parse-secret-patch.ts';

export async function dispatchAdminSecrets(
  method: string,
  url: string,
  rawBody: Buffer | undefined,
  secrets: AdminSecretsSurface,
): Promise<{ status: number; json?: Record<string, unknown> }> {
  const path = url.split('?')[0] ?? url;

  if (method === 'GET' && path === '/admin/secrets')
    return { status: 200, json: { ...secrets.status() } };

  if (method === 'PUT' && path === '/admin/secrets') {
    let payload: unknown;
    try {
      payload = JSON.parse((rawBody ?? Buffer.alloc(0)).toString('utf8')) as unknown;
    } catch {
      return { status: 400, json: { error: 'invalid JSON' } };
    }
    const parsed = parseSecretPatch(payload);

    if (!parsed.ok)
      return { status: 400, json: { error: parsed.error } };

    const updated = await secrets.apply(parsed.patch);
    return { status: 200, json: { updated } };
  }

  if (method === 'POST' && path === '/admin/secrets/reload') {
    const updated = await secrets.reload();
    return { status: 200, json: { updated } };
  }

  return { status: 404 };
}
