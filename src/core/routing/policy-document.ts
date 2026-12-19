/**
 * Whole-document check used before a route policy becomes active.
 * Project hints are resolved against the catalog; a failure rejects the document.
 */
import { validateDeploymentRoutes } from './catalog.ts';
import { resolvePinnedRoute } from './resolve.ts';
import { blankToUndefined } from './text.ts';
import type { ProjectRouteHint, RoutePolicyDocument } from './types.ts';

function copyHint(hint: ProjectRouteHint): ProjectRouteHint {
  const route = blankToUndefined(hint.route);
  const model = blankToUndefined(hint.model);
  const copy: { route?: string; model?: string } = {};

  if (route !== undefined)
    copy.route = route;
  if (model !== undefined)
    copy.model = model;

  return Object.freeze(copy);
}

/** Validate the catalog and every configured project hint. Returns a frozen copy. */
export function validateRoutePolicy(input: RoutePolicyDocument): RoutePolicyDocument {
  const catalog = validateDeploymentRoutes(input.catalog);
  const projects: Record<string, ProjectRouteHint> = {};

  for (const projectPath of Object.keys(input.projects)) {
    const hint = copyHint(input.projects[projectPath] ?? {});
    resolvePinnedRoute(catalog, hint);
    projects[projectPath] = hint;
  }

  return Object.freeze({
    catalog,
    projects: Object.freeze(projects),
  });
}
