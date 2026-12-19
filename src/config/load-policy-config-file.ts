import { readFileSync } from 'node:fs';

import type { PolicyConfig } from '../core/policy/index.ts';
import { parsePolicyConfig } from './policy-config.ts';

/** Read a policy file from disk and parse it. */
export function loadPolicyConfigFile(filePath: string): PolicyConfig {
  const yamlText = readFileSync(filePath, 'utf8');
  return parsePolicyConfig(yamlText);
}
