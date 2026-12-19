/** Route and model selection for one project, with or without a route catalog. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { RoutePolicyDocument } from '../routing/index.ts';
import { RouteContractError } from '../routing/index.ts';
import { createRouteSelector } from './route-selection.ts';
import { samplePolicy } from './sample-policy.ts';

const doc: RoutePolicyDocument = {
  catalog: {
    defaultRoute: 'default',
    routes: [
      { name: 'default', models: ['gpt-test', 'gpt-big'], defaultModel: 'gpt-test' },
      { name: 'gpu', models: ['llama'], defaultModel: 'llama' },
    ],
  },
  projects: { 'group/gpu': { route: 'gpu' } },
};

function policyModel(model: string) {
  return { ...samplePolicy(), model };
}

void test('createRouteSelector uses the policy model when no catalog is configured', () => {
  const select = createRouteSelector({
    document: undefined,
    defaultRoute: 'default',
    defaultModel: 'fallback',
  });
  assert.deepEqual(select('group/app', policyModel('gpt-test')), {
    route: 'default',
    model: 'gpt-test',
  });
});

void test('createRouteSelector falls back when the policy model is blank', () => {
  const select = createRouteSelector({
    document: undefined,
    defaultRoute: 'default',
    defaultModel: 'fallback',
  });
  assert.deepEqual(select('group/app', policyModel('  ')), { route: 'default', model: 'fallback' });
});

void test('createRouteSelector throws when neither policy nor default model is set', () => {
  const select = createRouteSelector({
    document: undefined,
    defaultRoute: 'default',
    defaultModel: undefined,
  });
  assert.throws(
    () => select('group/app', policyModel('')),
    new Error(
      'No model for project "group/app": set model in the policy or MIRA_WORKER_DEFAULT_MODEL',
    ),
  );
});

void test('createRouteSelector uses the catalog default model when the policy model is blank', () => {
  const select = createRouteSelector({
    document: doc,
    defaultRoute: 'default',
    defaultModel: 'fallback',
  });
  assert.deepEqual(select('group/app', policyModel('')), { route: 'default', model: 'gpt-test' });
});

void test('createRouteSelector keeps a policy model that the pinned route allows', () => {
  const select = createRouteSelector({
    document: doc,
    defaultRoute: 'default',
    defaultModel: 'fallback',
  });
  assert.deepEqual(select('group/app', policyModel('gpt-big')), {
    route: 'default',
    model: 'gpt-big',
  });
});

void test('createRouteSelector follows a project route pin', () => {
  const select = createRouteSelector({
    document: doc,
    defaultRoute: 'default',
    defaultModel: 'fallback',
  });
  assert.deepEqual(select('group/gpu', policyModel('')), { route: 'gpu', model: 'llama' });
});

void test('createRouteSelector rejects a policy model the pinned route does not allow', () => {
  const select = createRouteSelector({
    document: doc,
    defaultRoute: 'default',
    defaultModel: 'fallback',
  });
  assert.throws(
    () => select('group/gpu', policyModel('gpt-test')),
    (error: unknown) => {
      assert.ok(error instanceof RouteContractError);
      assert.equal(error.code, 'model-not-allowed');
      return true;
    },
  );
});
