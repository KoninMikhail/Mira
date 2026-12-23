/** Analytics is opt-in and does not inherit operational credentials or project access. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { readAnalyticsConfig } from './analytics.ts';

void test('analytics config scopes and separates report credentials', () => {
  assert.equal(readAnalyticsConfig({}), undefined);
  const env = {
    MIRA_ANALYTICS_TOKEN: 'read',
    MIRA_ANALYTICS_PROJECTS: ' team/app,team/other,team/app ',
    GITLAB_WEBHOOK_SECRET: 'hook',
  };
  assert.deepEqual(readAnalyticsConfig(env)?.projects, ['team/app', 'team/other']);
  for (const bad of [
    { MIRA_ANALYTICS_PROJECTS: '' },
    { MIRA_ANALYTICS_TOKEN: '' },
    { GITLAB_WEBHOOK_SECRET: '' },
    { MIRA_ADMIN_TOKEN: 'read' },
    { MIRA_ANALYTICS_PEOPLE_TOKEN: 'read' },
  ])
    assert.throws(() => readAnalyticsConfig({ ...env, ...bad }));
});
