import assert from 'node:assert/strict';
import { test } from 'node:test';

import { validateDeploymentRoutes } from './catalog.ts';
import { RouteContractError } from './errors.ts';
import { catalog } from './sample-catalog.ts';

void test('validateDeploymentRoutes rejects duplicate route names', () => {
  const routes = catalog();

  assert.throws(
    () =>
      validateDeploymentRoutes({
        ...routes,
        routes: [
          routes.routes[0]!,
          { name: 'deepseek', models: ['deepseek-chat'], defaultModel: 'deepseek-chat' },
        ],
      }),
    (err: unknown) => {
      assert.ok(err instanceof RouteContractError);
      assert.equal(err.code, 'duplicate-route');
      return true;
    },
  );
});

void test('validateDeploymentRoutes requires the configured default route', () => {
  assert.throws(
    () => validateDeploymentRoutes({ ...catalog(), defaultRoute: 'claude' }),
    (err: unknown) => {
      assert.ok(err instanceof RouteContractError);
      assert.equal(err.code, 'missing-default');
      return true;
    },
  );
});
