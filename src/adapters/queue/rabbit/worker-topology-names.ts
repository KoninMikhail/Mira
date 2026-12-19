import type { WorkerTopologyNames } from './types.ts';

export function workerTopologyNames(prefix: string): WorkerTopologyNames {
  return {
    commandExchange: `${prefix}.worker.commands`,
    resultExchange: `${prefix}.worker.results`,
    deadExchange: `${prefix}.worker.dlx`,
    deadQueue: `${prefix}.worker.dead`,
    resultQueue: `${prefix}.core.results`,
    routeQueue(route: string): string {
      return `${prefix}.worker.route.${route}`;
    },
  };
}
