/**
 * Opt-in check against the embedded OpenCode host. `npm test` skips it.
 * Set MIRA_OPENCODE_IT=1 to ask the permission engine and store a credential.
 * This test does not call a model.
 */
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { OPENCODE_PERMISSIONS } from './open-code-permissions.ts';
import { sdkCreateOptions } from './sdk-create-options.ts';

const DENIED_ACTIONS = [
  'shell',
  'edit',
  'webfetch',
  'websearch',
  'external_directory',
  'read',
] as const;
const SECRET = 'sk-it-secret-1';

test(
  'opencode real host: denied actions and credential isolation',
  {
    skip:
      process.env['MIRA_OPENCODE_IT'] === '1'
        ? false
        : 'set MIRA_OPENCODE_IT=1 to run against the real OpenCode host',
    timeout: 120_000,
  },
  async () => {
    const scratch = await mkdtemp(join(tmpdir(), 'oc-it-'));
    let host: { close(): Promise<void> } | undefined;
    try {
      await mkdir(join(scratch, 'config'));
      await mkdir(join(scratch, 'repo'));
      const { OpenCode } = await import('@opencode/sdk');
      const created = await OpenCode.create(sdkCreateOptions(join(scratch, 'config')));
      host = created;
      const session = await created.sessions.create({
        title: 'mira-it',
        location: { directory: join(scratch, 'repo') },
        permissions: [...OPENCODE_PERMISSIONS],
      });
      for (const action of DENIED_ACTIONS) {
        const answer = await created.permission.create({
          sessionID: session.id,
          action,
          resources: ['*'],
        });
        assert.equal(answer.effect, 'deny');
      }
      const before = { ...process.env };
      await created.credential.create({
        integrationID: 'anthropic',
        label: 'mira-it',
        value: { type: 'key', key: SECRET },
        activate: true,
      });
      assert.deepEqual({ ...process.env }, before);
      assert.equal(
        Object.values(process.env).some((value) => value?.includes(SECRET)),
        false,
      );
    } finally {
      await host?.close();
      await rm(scratch, { recursive: true, force: true });
    }
  },
);
