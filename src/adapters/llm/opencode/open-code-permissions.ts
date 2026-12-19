import type { OpenCodePermissionRule } from './open-code-permission-rule.ts';

export const OPENCODE_PERMISSIONS: readonly OpenCodePermissionRule[] = Object.freeze([
  { action: '*', resource: '*', effect: 'deny' },
  { action: 'edit', resource: '*', effect: 'deny' },
  { action: 'shell', resource: '*', effect: 'deny' },
  { action: 'webfetch', resource: '*', effect: 'deny' },
  { action: 'websearch', resource: '*', effect: 'deny' },
  { action: 'external_directory', resource: '*', effect: 'deny' },
]);
