/** One named worker pool and the models it is allowed to run. */
export interface RouteDefinition {
  readonly name: string;
  readonly models: readonly string[];
  readonly defaultModel: string;
}

/** Deployment route table. `defaultRoute` must name one entry in `routes`. */
export interface DeploymentRoutes {
  readonly defaultRoute: string;
  readonly routes: readonly RouteDefinition[];
}

/**
 * Per-project selection input. `route` wins over the deployment default.
 * `model` is a legacy override and is never looked up as a route name.
 */
export interface ProjectRouteHint {
  readonly route?: string;
  readonly model?: string;
}

/** Effective route and model copied onto a request. */
export interface PinnedRouteSelection {
  readonly route: string;
  readonly model: string;
}

/** Catalog plus the project hints that must be valid before activation. */
export interface RoutePolicyDocument {
  readonly catalog: DeploymentRoutes;
  readonly projects: Readonly<Record<string, ProjectRouteHint>>;
}
