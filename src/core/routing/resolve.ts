/**
 * Select a route and model. A model string is never used as a route name,
 * and an unknown project route does not fall back to the default.
 */
import { validateDeploymentRoutes } from './catalog.ts';
import { RouteContractError } from './errors.ts';
import { blankToUndefined } from './text.ts';
import type { DeploymentRoutes, PinnedRouteSelection, ProjectRouteHint } from './types.ts';

/** Pin the route and model for one project hint. */
export function resolvePinnedRoute(
  catalog: DeploymentRoutes,
  project: ProjectRouteHint,
): PinnedRouteSelection {
  const validated = validateDeploymentRoutes(catalog);
  const requested = blankToUndefined(project.route);
  const routeName = requested ?? validated.defaultRoute;
  const route = validated.routes.find((candidate) => candidate.name === routeName);

  if (!route) {
    if (requested === undefined)
      throw new RouteContractError(
        'missing-default',
        `configured default route "${routeName}" is not defined`,
      );

    throw new RouteContractError('unknown-route', `unknown route "${requested}"`);
  }

  const modelOverride = blankToUndefined(project.model);

  if (modelOverride !== undefined && !route.models.includes(modelOverride))
    throw new RouteContractError(
      'model-not-allowed',
      `model "${modelOverride}" is not allowed on route "${route.name}"`,
    );

  return Object.freeze({
    route: route.name,
    model: modelOverride ?? route.defaultModel,
  });
}
