/**
 * YAML route catalog: absent section stays legacy; a present section is
 * validated before it can become the active policy.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { resolvePinnedRoute, RouteContractError } from '../core/routing/index.ts';
import { parseRouteCatalogYaml } from './route-catalog.ts';

const LEGACY = `
defaults:
  strictness: balanced
  model: ""
`;

const ROUTES = `
routes:
  default: deepseek
  pools:
    - name: deepseek
      models: [deepseek-chat, deepseek-reasoner]
      default_model: deepseek-chat
    - name: grok
      models: [grok-4]
      default_model: grok-4
projects:
  group/overridden:
    route: grok
  group/model:
    model: deepseek-reasoner
`;

void test('parseRouteCatalogYaml ignores a policy document with no routes section', () => {
  assert.equal(parseRouteCatalogYaml(LEGACY), undefined);
});

void test('parseRouteCatalogYaml reads the default route and explicit project overrides', () => {
  const parsed = parseRouteCatalogYaml(ROUTES);

  assert.ok(parsed);
  assert.equal(parsed.catalog.defaultRoute, 'deepseek');
  assert.deepEqual(resolvePinnedRoute(parsed.catalog, parsed.projects['group/overridden'] ?? {}), {
    route: 'grok',
    model: 'grok-4',
  });
  assert.deepEqual(resolvePinnedRoute(parsed.catalog, parsed.projects['group/model'] ?? {}), {
    route: 'deepseek',
    model: 'deepseek-reasoner',
  });
  assert.equal(resolvePinnedRoute(parsed.catalog, {}).model, 'deepseek-chat');
});

void test('parseRouteCatalogYaml distinguishes missing and invalid default_model fields', () => {
  const defaultModelLine = '      default_model: deepseek-chat\n';
  assert.throws(() => parseRouteCatalogYaml(ROUTES.replace(defaultModelLine, '')), {
    code: 'invalid-catalog',
    message: 'route "deepseek" is missing default_model',
  });

  for (const value of ['null', 'false', '0', "''"])
    assert.throws(
      () =>
        parseRouteCatalogYaml(ROUTES.replace(defaultModelLine, `      default_model: ${value}\n`)),
      {
        code: 'invalid-catalog',
        message: 'routes.pools[0].default_model: expected a string',
      },
    );
});

void test('parseRouteCatalogYaml rejects duplicate names and an unsupported override', () => {
  const duplicate = `
routes:
  default: deepseek
  pools:
    - name: deepseek
      models: [deepseek-chat]
      default_model: deepseek-chat
    - name: deepseek
      models: [deepseek-chat]
      default_model: deepseek-chat
`;
  assert.throws(
    () => parseRouteCatalogYaml(duplicate),
    (err: unknown) => {
      assert.ok(err instanceof RouteContractError);
      assert.equal(err.code, 'duplicate-route');
      return true;
    },
  );

  const unsupported = `
routes:
  default: deepseek
  pools:
    - name: deepseek
      models: [deepseek-chat]
      default_model: deepseek-chat
projects:
  group/app:
    model: grok-4
`;
  assert.throws(
    () => parseRouteCatalogYaml(unsupported),
    (err: unknown) => {
      assert.ok(err instanceof RouteContractError);
      assert.equal(err.code, 'model-not-allowed');
      assert.match(err.message, /route "deepseek"/);
      return true;
    },
  );
});
