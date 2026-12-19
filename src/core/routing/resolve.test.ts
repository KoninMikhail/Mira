import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RouteContractError } from './errors.ts';
import { resolvePinnedRoute } from './resolve.ts';
import { catalog } from './sample-catalog.ts';

void test('resolvePinnedRoute uses the configured default and its default model', () => {
  const pin = resolvePinnedRoute(catalog(), {});

  assert.deepEqual(pin, { route: 'deepseek', model: 'deepseek-chat' });
  assert.equal(Object.isFrozen(pin), true);
});

void test('resolvePinnedRoute applies an explicit project route', () => {
  const pin = resolvePinnedRoute(catalog(), { route: 'grok' });

  assert.deepEqual(pin, { route: 'grok', model: 'grok-4' });
});

void test('resolvePinnedRoute accepts a model only when it is on the selected route', () => {
  const pin = resolvePinnedRoute(catalog(), { model: 'deepseek-reasoner' });

  assert.deepEqual(pin, { route: 'deepseek', model: 'deepseek-reasoner' });
});

void test('resolvePinnedRoute rejects an unsupported model without changing route', () => {
  assert.throws(
    () => resolvePinnedRoute(catalog(), { route: 'grok', model: 'deepseek-chat' }),
    (err: unknown) => {
      assert.ok(err instanceof RouteContractError);
      assert.equal(err.code, 'model-not-allowed');
      assert.match(err.message, /route "grok"/);
      assert.match(err.message, /deepseek-chat/);
      return true;
    },
  );
});

void test('resolvePinnedRoute does not treat a model string as a route name', () => {
  assert.throws(
    () => resolvePinnedRoute(catalog(), { model: 'grok' }),
    (err: unknown) => {
      assert.ok(err instanceof RouteContractError);
      assert.equal(err.code, 'model-not-allowed');
      assert.match(err.message, /route "deepseek"/);
      assert.doesNotMatch(err.message, /selected route "grok"/);
      return true;
    },
  );

  const pin = resolvePinnedRoute(catalog(), { model: '   ' });
  assert.equal(pin.route, 'deepseek');
  assert.equal(pin.model, 'deepseek-chat');
});

void test('resolvePinnedRoute rejects an unknown project route without falling back', () => {
  assert.throws(
    () => resolvePinnedRoute(catalog(), { route: 'claude' }),
    (err: unknown) => {
      assert.ok(err instanceof RouteContractError);
      assert.equal(err.code, 'unknown-route');
      return true;
    },
  );

  assert.equal(resolvePinnedRoute(catalog(), {}).route, 'deepseek');
});
