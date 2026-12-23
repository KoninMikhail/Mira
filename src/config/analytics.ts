import { ConfigError } from './load-config.ts';

/** Loaded after the core env file, like loadConfig(). */
export function readAnalyticsConfig(env: NodeJS.ProcessEnv = process.env) {
  const token = env['MIRA_ANALYTICS_TOKEN']?.trim();
  const peopleToken = env['MIRA_ANALYTICS_PEOPLE_TOKEN']?.trim();
  const projects = [
    ...new Set(
      (env['MIRA_ANALYTICS_PROJECTS'] ?? '')
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean),
    ),
  ];
  if (!token && !peopleToken && projects.length === 0)
    return;
  if (!token || projects.length === 0)
    throw new ConfigError('Set both MIRA_ANALYTICS_TOKEN and MIRA_ANALYTICS_PROJECTS');
  if (!env['GITLAB_WEBHOOK_SECRET']?.trim())
    throw new ConfigError('GITLAB_WEBHOOK_SECRET is required for analytics collection');
  const serviceKeys = [
    env['MIRA_ADMIN_TOKEN'],
    env['GITLAB_TOKEN'],
    env['GITLAB_WEBHOOK_SECRET'],
  ].map((key) => key?.trim());
  if (
    [token, peopleToken].some((key) => key && (/\s/.test(key) || serviceKeys.includes(key)))
    || token === peopleToken
  )
    throw new ConfigError('Use distinct analytics, admin, webhook and GitLab credentials');
  return { token, peopleToken, projects };
}
