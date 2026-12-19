/** Unit tests for per-project policy resolution (defaults ← project override). */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parsePolicyConfig } from '../../config/policy-config.ts';
import { resolvePolicy } from './resolve-policy.ts';

const VALID_YAML = `
defaults:
  review_on: [open, ready, manual]
  strictness: balanced
  ignored_globs:
    - "**/*.lock"
    - "**/dist/**"
  decomposition:
    mode: single

projects:
  devops/ai-agents/pilot-a:
    strictness: strict
    review_on: [open, ready, push, manual]
`;

void test('resolvePolicy merges defaults with per-project overrides', () => {
  const config = parsePolicyConfig(VALID_YAML);

  const pilotA = resolvePolicy(config, 'devops/ai-agents/pilot-a');
  assert.equal(pilotA.strictness, 'strict');
  assert.equal(pilotA.reviewOn.push, true);
  assert.equal(pilotA.model, '');

  const pilotB = resolvePolicy(config, 'devops/ai-agents/pilot-b');
  assert.equal(pilotB.strictness, 'balanced');
  assert.equal(pilotB.reviewOn.push, false);

  const unknown = resolvePolicy(config, 'other/unknown');
  assert.deepEqual(unknown, config.defaults);
});
