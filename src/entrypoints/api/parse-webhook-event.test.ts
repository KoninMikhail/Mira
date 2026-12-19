/** Unit tests for GitLab webhook parsing. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { parseWebhookEvent } from './parse-webhook-event.ts';

function mrPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    object_kind: 'merge_request',
    project: { id: 42, path_with_namespace: 'group/app' },
    object_attributes: {
      iid: 7,
      action: 'open',
      state: 'opened',
      work_in_progress: false,
      source_branch: 'feature/x',
      target_branch: 'main',
      title: 'Test MR',
      last_commit: { id: 'sha-open-1' },
    },
    ...overrides,
  };
}

void test('parseWebhookEvent maps MR open (non-draft)', () => {
  const event = parseWebhookEvent('Merge Request Hook', mrPayload());
  assert.ok(event);
  assert.equal(event.kind, 'mr');

  if (event.kind !== 'mr')
    return;

  assert.equal(event.projectId, 'group/app');
  assert.equal(event.mrIid, 7);
  assert.equal(event.headSha, 'sha-open-1');
  assert.equal(event.action, 'open');
  assert.equal(event.isDraft, false);
  assert.equal(event.draftTransition, false);
  assert.equal(event.hasNewCommits, false);
});

void test('parseWebhookEvent extracts MR note with author', () => {
  const event = parseWebhookEvent('Note Hook', {
    object_kind: 'note',
    project: { id: 1, path_with_namespace: 'group/app' },
    object_attributes: {
      id: 88,
      note: '@mira review',
      noteable_type: 'MergeRequest',
      discussion_id: 'disc-1',
      action: 'create',
      system: false,
    },
    merge_request: { iid: 3, last_commit: { id: 'note-sha' } },
    user: { username: 'dev.user' },
  });
  assert.deepEqual(event, {
    kind: 'note',
    projectId: 'group/app',
    mrIid: 3,
    headSha: 'note-sha',
    body: '@mira review',
    action: 'create',
    system: false,
    noteId: 88,
    discussionId: 'disc-1',
    author: 'dev.user',
  });
});

void test('parseWebhookEvent defaults note action and captures discussion id', () => {
  const event = parseWebhookEvent('Note Hook', {
    object_kind: 'note',
    project: { path_with_namespace: 'group/app' },
    object_attributes: {
      note: 'это точно баг?',
      noteable_type: 'MergeRequest',
      discussion_id: 'abc',
    },
    merge_request: { iid: 3, last_commit: { id: 'note-sha' } },
  });
  assert.ok(event && event.kind === 'note');
  assert.equal(event.action, 'create');
  assert.equal(event.system, false);
  assert.equal(event.discussionId, 'abc');
  assert.equal(event.author, undefined);
});

void test('parseWebhookEvent ignores non-MR notes', () => {
  assert.equal(
    parseWebhookEvent('Note Hook', {
      object_kind: 'note',
      project: { id: 1 },
      object_attributes: { note: 'hi', noteable_type: 'Issue' },
    }),
    undefined,
  );
});

void test('parseWebhookEvent returns undefined for malformed payloads', () => {
  assert.equal(parseWebhookEvent('Merge Request Hook', null), undefined);
  assert.equal(parseWebhookEvent('Merge Request Hook', 'bad'), undefined);
  assert.equal(
    parseWebhookEvent('Merge Request Hook', { object_kind: 'merge_request' }),
    undefined,
  );
  assert.equal(parseWebhookEvent(undefined, mrPayload()), undefined);
});
