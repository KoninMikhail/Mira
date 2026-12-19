/** Membership cache: unknown until the first successful project listing. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { MembershipCache } from './membership.ts';

void test('a new cache has not listed projects yet', () => {
  const cache = new MembershipCache();
  assert.equal(cache.isMember('group/app'), undefined);
});

void test('replace indexes the numeric id and the project path', () => {
  const cache = new MembershipCache();
  cache.replace([{ id: 12, path: 'group/app' }]);
  assert.equal(cache.isMember('group/app'), true);
  assert.equal(cache.isMember('12'), true);
  assert.equal(cache.isMember('group/other'), false);
});

void test('a later empty replace is a known empty set', () => {
  const cache = new MembershipCache();
  cache.replace([{ id: 12, path: 'group/app' }]);
  cache.replace([]);
  assert.equal(cache.isMember('group/app'), false);
});
