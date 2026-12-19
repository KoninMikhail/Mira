import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { OpenCodePermissionRule } from './open-code-permission-rule.ts';
import { OPENCODE_PERMISSIONS } from './open-code-permissions.ts';

const DENIED_ACTIONS = ['edit', 'shell', 'webfetch', 'websearch', 'external_directory'] as const;

test('the permission set denies every action and never asks', () => {
  assert.deepEqual(OPENCODE_PERMISSIONS, [
    { action: '*', resource: '*', effect: 'deny' },
    { action: 'edit', resource: '*', effect: 'deny' },
    { action: 'shell', resource: '*', effect: 'deny' },
    { action: 'webfetch', resource: '*', effect: 'deny' },
    { action: 'websearch', resource: '*', effect: 'deny' },
    { action: 'external_directory', resource: '*', effect: 'deny' },
  ]);
  assert.equal(
    OPENCODE_PERMISSIONS.every((rule) => rule.effect !== 'ask'),
    true,
  );
  for (const action of DENIED_ACTIONS) {
    const last: OpenCodePermissionRule | undefined = OPENCODE_PERMISSIONS.findLast(
      (rule) => rule.action === action || rule.action === '*',
    );
    assert.equal(last?.effect, 'deny');
  }
});
