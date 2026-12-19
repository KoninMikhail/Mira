import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ActiveRoutePolicy } from './active-policy.ts';
import { RouteContractError } from './errors.ts';
import { resolvePinnedRoute } from './resolve.ts';
import { document } from './sample-document.ts';

void test('ActiveRoutePolicy keeps the last good policy when reload is rejected', () => {
  const policy = new ActiveRoutePolicy(document());
  const before = policy.current();

  assert.throws(
    () =>
      policy.reload({
        catalog: {
          defaultRoute: 'deepseek',
          routes: [
            {
              name: 'deepseek',
              models: ['deepseek-chat'],
              defaultModel: 'deepseek-chat',
            },
            {
              name: 'deepseek',
              models: ['deepseek-chat'],
              defaultModel: 'deepseek-chat',
            },
          ],
        },
        projects: {},
      }),
    (err: unknown) => {
      assert.ok(err instanceof RouteContractError);
      assert.equal(err.code, 'duplicate-route');
      return true;
    },
  );

  assert.equal(policy.current(), before);
  assert.equal(policy.current().catalog.defaultRoute, 'deepseek');
});

void test('a later reload does not rewrite an already pinned envelope', () => {
  const policy = new ActiveRoutePolicy(
    document({ 'group/app': { route: 'grok', model: 'grok-4' } }),
  );
  const pin = resolvePinnedRoute(policy.current().catalog, policy.hintFor('group/app'));

  policy.reload(document());

  assert.equal(pin.route, 'grok');
  assert.equal(pin.model, 'grok-4');
  assert.equal(
    resolvePinnedRoute(policy.current().catalog, policy.hintFor('group/app')).route,
    'deepseek',
  );
  assert.equal(Object.isFrozen(policy.current()), true);
});
