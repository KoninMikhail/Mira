/**
 * Optional auto-webhook (onboarding): when on, the api role keeps one Mira
 * project hook in every project where the bot is Maintainer.
 */
export interface AutoWebhookSettings {
  /** Full hook URL: MIRA_PUBLIC_URL without trailing slashes + '/webhook'. */
  hookUrl: string;
  intervalMs: number;
}

export const DEFAULT_HOOK_RECONCILE_MS = 300_000;

const ON = new Set(['true', '1', 'on']);
const OFF = new Set(['', 'false', '0', 'off']);

function isEnabled(raw: string | undefined): boolean {
  const value = (raw ?? '').trim().toLowerCase();
  if (ON.has(value))
    return true;
  if (OFF.has(value))
    return false;
  throw new Error(`MIRA_AUTO_WEBHOOK must be true or false, got "${raw ?? ''}"`);
}

function publicBase(raw: string | undefined): string {
  const value = (raw ?? '').trim();
  let parsed: URL | undefined;
  try {
    parsed = new URL(value);
  } catch {
    parsed = undefined;
  }
  const httpScheme = parsed?.protocol === 'http:' || parsed?.protocol === 'https:';
  if (!httpScheme)
    throw new Error('MIRA_AUTO_WEBHOOK=true requires MIRA_PUBLIC_URL (absolute http or https URL)');
  return value.replace(/\/+$/, '');
}

function intervalMs(raw: string | undefined): number {
  const value = Number(raw ?? DEFAULT_HOOK_RECONCILE_MS);
  return Number.isInteger(value) && value > 0
    ? value
    : DEFAULT_HOOK_RECONCILE_MS;
}

export function readAutoWebhookSettings(
  env: NodeJS.ProcessEnv,
  webhookSecret: string,
): AutoWebhookSettings | undefined {
  if (!isEnabled(env['MIRA_AUTO_WEBHOOK']))
    return undefined;

  const base = publicBase(env['MIRA_PUBLIC_URL']);

  if (webhookSecret === '')
    throw new Error('MIRA_AUTO_WEBHOOK=true requires GITLAB_WEBHOOK_SECRET');

  return { hookUrl: `${base}/webhook`, intervalMs: intervalMs(env['MIRA_HOOK_RECONCILE_MS']) };
}
