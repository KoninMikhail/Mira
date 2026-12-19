import type { DeploymentRoutes } from './types.ts';

export function catalog(): DeploymentRoutes {
  return {
    defaultRoute: 'deepseek',
    routes: [
      {
        name: 'deepseek',
        models: ['deepseek-chat', 'deepseek-reasoner'],
        defaultModel: 'deepseek-chat',
      },
      {
        name: 'grok',
        models: ['grok-4'],
        defaultModel: 'grok-4',
      },
    ],
  };
}
