/**
 * Picks the worker route and model for one project.
 * A route catalog wins; without one, the execution defaults apply.
 */
import { isPresent } from '../../shared/lib/guards/index.ts';
import type { ProjectPolicy } from '../policy/index.ts';
import {
  resolvePinnedRoute,
  type ProjectRouteHint,
  type RoutePolicyDocument,
} from '../routing/index.ts';

export type RouteSelector = (
  projectId: string,
  policy: ProjectPolicy,
) => { route: string; model: string };

function trimmedModel(model: string): string | undefined {
  const trimmed = model.trim();
  if (trimmed.length === 0)
    return undefined;
  return trimmed;
}

function modelFromHint(hint: ProjectRouteHint, policy: ProjectPolicy): string | undefined {
  if (isPresent(hint.model))
    return hint.model;
  return trimmedModel(policy.model);
}

function selectFromCatalog(
  document: RoutePolicyDocument,
  projectId: string,
  policy: ProjectPolicy,
): { route: string; model: string } {
  const hint = document.projects[projectId] ?? {};
  const model = modelFromHint(hint, policy);
  const request: ProjectRouteHint = {
    ...(isPresent(hint.route)
      ? { route: hint.route }
      : {}),
    ...(isPresent(model)
      ? { model }
      : {}),
  };
  const pinned = resolvePinnedRoute(document.catalog, request);
  return { route: pinned.route, model: pinned.model };
}

function selectWithoutCatalog(
  projectId: string,
  policy: ProjectPolicy,
  defaultRoute: string,
  defaultModel: string | undefined,
): { route: string; model: string } {
  const fromPolicy = trimmedModel(policy.model);
  const model = isPresent(fromPolicy)
    ? fromPolicy
    : defaultModel;
  if (!isPresent(model))
    throw new Error(
      `No model for project "${projectId}": set model in the policy or MIRA_WORKER_DEFAULT_MODEL`,
    );
  return { route: defaultRoute, model };
}

export function createRouteSelector(input: {
  document: RoutePolicyDocument | undefined;
  defaultRoute: string;
  defaultModel: string | undefined;
}): RouteSelector {
  return (projectId, policy) => {
    const document = input.document;
    if (isPresent(document))
      return selectFromCatalog(document, projectId, policy);
    return selectWithoutCatalog(projectId, policy, input.defaultRoute, input.defaultModel);
  };
}
