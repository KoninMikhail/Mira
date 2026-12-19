import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RouteContractError } from './errors.ts';
import { validateRoutePolicy } from './policy-document.ts';
import { document } from './sample-document.ts';

void test('validateRoutePolicy rejects a project override the catalog cannot run', () => {
  assert.throws(
    () =>
      validateRoutePolicy(
        document({
          'group/app': { route: 'grok', model: 'deepseek-chat' },
        }),
      ),
    (err: unknown) => {
      assert.ok(err instanceof RouteContractError);
      assert.equal(err.code, 'model-not-allowed');
      return true;
    },
  );
});
