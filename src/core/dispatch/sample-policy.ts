/** Sample core inputs for dispatch tests. Not used at runtime. */
import { defaultProjectPolicy, type ProjectPolicy } from '../policy/index.ts';

export function samplePolicy(): ProjectPolicy {
  return {
    ...defaultProjectPolicy,
    reviewOn: { ...defaultProjectPolicy.reviewOn },
    decomposition: { ...defaultProjectPolicy.decomposition },
    locale: 'en',
    strictness: 'balanced',
    ignoredGlobs: ['**/*.lock'],
    model: 'gpt-test',
  };
}
