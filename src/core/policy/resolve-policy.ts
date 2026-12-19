import { mergeProjectPolicy } from './merge-project-policy.ts';
import type { PolicyConfig, ProjectPolicy } from './types.ts';

/** Effective policy for `projectPath` = defaults deep-merged with `projects[path]`. */
export function resolvePolicy(config: PolicyConfig, projectPath: string): ProjectPolicy {
  const override = config.projects[projectPath];

  if (!override)
    return config.defaults;

  return mergeProjectPolicy(config.defaults, override);
}
