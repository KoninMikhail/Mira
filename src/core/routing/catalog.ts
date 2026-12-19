/**
 * Validate a route catalog. Validation copies its input; callers keep their
 * own objects.
 */
import { RouteContractError } from './errors.ts';
import type { DeploymentRoutes, RouteDefinition } from './types.ts';

const ROUTE_NAME = /^[a-z][a-z0-9_-]{0,62}$/;

function expectModels(models: readonly string[], path: string): readonly string[] {
  if (models.length === 0)
    throw new RouteContractError('invalid-catalog', `${path}: model allowlist is empty`);

  const copy: string[] = [];
  for (let i = 0; i < models.length; i++) {
    const model = models[i];

    if (typeof model !== 'string' || model.trim() === '')
      throw new RouteContractError('invalid-catalog', `${path}.models[${String(i)}] is empty`);

    copy.push(model.trim());
  }
  return Object.freeze(copy);
}

function copyRoute(route: RouteDefinition, index: number): RouteDefinition {
  const name = typeof route.name === 'string'
    ? route.name.trim()
    : '';

  if (!ROUTE_NAME.test(name))
    throw new RouteContractError(
      'invalid-catalog',
      `routes[${String(index)}].name must be a lowercase route id`,
    );

  if (typeof route.defaultModel !== 'string' || route.defaultModel.trim() === '')
    throw new RouteContractError('invalid-catalog', `route "${name}" is missing a default model`);

  const models = expectModels(route.models, `route "${name}"`);
  const defaultModel = route.defaultModel.trim();

  if (!models.includes(defaultModel))
    throw new RouteContractError(
      'invalid-catalog',
      `route "${name}" default model is not in the allowlist`,
    );

  return Object.freeze({ name, models, defaultModel });
}

/** Copy a catalog, requiring unique names and a default that exists. */
export function validateDeploymentRoutes(input: DeploymentRoutes): DeploymentRoutes {
  if (!Array.isArray(input.routes))
    throw new RouteContractError('invalid-catalog', 'routes must be a list');

  const routes: RouteDefinition[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < input.routes.length; i++) {
    const route = copyRoute(input.routes[i]!, i);

    if (seen.has(route.name))
      throw new RouteContractError('duplicate-route', `duplicate route name "${route.name}"`);

    seen.add(route.name);
    routes.push(route);
  }

  const defaultRoute = typeof input.defaultRoute === 'string'
    ? input.defaultRoute.trim()
    : '';

  if (defaultRoute === '' || !seen.has(defaultRoute))
    throw new RouteContractError(
      'missing-default',
      `configured default route "${defaultRoute}" is not defined`,
    );

  return Object.freeze({
    defaultRoute,
    routes: Object.freeze(routes),
  });
}
