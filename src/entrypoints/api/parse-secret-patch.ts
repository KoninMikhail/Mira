import { isRotatableKey, type SecretPatch } from '../../config/runtime-secrets.ts';

export function parseSecretPatch(
  body: unknown,
): { ok: true; patch: SecretPatch } | { ok: false; error: string } {
  const isJsonObject = body !== null && typeof body === 'object' && !Array.isArray(body);

  if (!isJsonObject)
    return { ok: false, error: 'JSON object expected' };

  const record = body as Record<string, unknown>;
  const patch: SecretPatch = {};
  for (const [key, value] of Object.entries(record)) {
    if (!isRotatableKey(key))
      return { ok: false, error: `unknown key: ${key}` };

    if (typeof value !== 'string' || value.trim() === '')
      return { ok: false, error: `${key} must be a non-empty string` };

    patch[key] = value.trim();
  }

  if (Object.keys(patch).length === 0)
    return { ok: false, error: 'no rotatable keys in body' };

  return { ok: true, patch };
}
