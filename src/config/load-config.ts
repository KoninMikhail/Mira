/**
 * Typed configuration loaded from the environment. Validation happens at
 * startup so a bad config fails early rather than surprising us at runtime.
 */

export interface MiraConfig {
  gitlab: {
    baseUrl: string;
    token: string;
    /** Shared secret for the `X-Gitlab-Token` webhook header. Empty = unverified. */
    webhookSecret: string;
  };
}

export class ConfigError extends Error {}

function required(name: string, value: string | undefined): string {
  if (!value?.trim())
    throw new ConfigError(`Missing required environment variable: ${name}`);

  return value;
}

/**
 * Loads config from `process.env`. Throws `ConfigError` listing the first
 * missing variable. Optional sections (e.g. for PoC subsets) can be loaded
 * lazily by callers that only need part of the config.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): MiraConfig {
  return {
    gitlab: {
      baseUrl: required('GITLAB_BASE_URL', env['GITLAB_BASE_URL']),
      token: required('GITLAB_TOKEN', env['GITLAB_TOKEN']),
      webhookSecret: env['GITLAB_WEBHOOK_SECRET'] ?? '',
    },
  };
}
