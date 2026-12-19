import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildWorkspaceDirName } from './build-workspace-dir-name.ts';

void test('buildWorkspaceDirName slugs the project id and stamps the MR and time', () => {
  const now = new Date('2026-06-01T12:00:00.000Z');

  assert.equal(
    buildWorkspaceDirName({ projectId: 'group/app', mrIid: 7, now }),
    `mira-work-group-app-mr7-${String(now.getTime())}`,
  );
});
