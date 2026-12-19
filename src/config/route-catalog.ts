/**
 * Read the optional `routes` section of a policy YAML document.
 * Absence means the legacy deployment has no typed catalog. A present
 * section is validated before it is returned.
 */
import { parse as parseYaml } from 'yaml';

import type {
  DeploymentRoutes,
  ProjectRouteHint,
  RoutePolicyDocument,
} from '../core/routing/index.ts';
import { RouteContractError, validateRoutePolicy } from '../core/routing/index.ts';

function fail(code: RouteContractError['code'], message: string): never {
  throw new RouteContractError(code, message);
}

function requireField(
  record: Record<string, unknown>,
  key: string,
  code: RouteContractError['code'],
  message: string,
): unknown {
  const value = record[key];
  if (value === undefined)
    fail(code, message);
  return value;
}

function expectMapping(value: unknown, path: string): Record<string, unknown> {
  const isMapping = value !== null && typeof value === 'object' && !Array.isArray(value);

  if (!isMapping)
    fail('invalid-catalog', `${path}: expected a mapping`);

  return value as Record<string, unknown>;
}

function expectName(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.trim() === '')
    fail('invalid-catalog', `${path}: expected a string`);

  return value.trim();
}

function parseModels(value: unknown, path: string): string[] {
  if (!Array.isArray(value) || value.length === 0)
    fail('invalid-catalog', `${path}: expected a model list`);

  const models: string[] = [];
  for (let i = 0; i < value.length; i++) {
    const item = value[i];

    if (typeof item !== 'string' || item.trim() === '')
      fail('invalid-catalog', `${path}[${String(i)}]: expected a model id`);

    models.push(item.trim());
  }
  return models;
}

function parseCatalog(value: unknown): DeploymentRoutes {
  const record = expectMapping(value, 'routes');
  const defaultRoute = requireField(
    record,
    'default',
    'missing-default',
    'routes.default is required',
  );
  const pools = record['pools'];

  if (!Array.isArray(pools))
    fail('invalid-catalog', 'routes.pools must be a list');

  const routes = pools.map((pool, index) => {
    const entry = expectMapping(pool, `routes.pools[${String(index)}]`);
    const name = expectName(entry['name'], `routes.pools[${String(index)}].name`);
    const defaultModel = requireField(
      entry,
      'default_model',
      'invalid-catalog',
      `route "${name}" is missing default_model`,
    );

    return {
      name,
      models: parseModels(entry['models'], `routes.pools[${String(index)}].models`),
      defaultModel: expectName(defaultModel, `routes.pools[${String(index)}].default_model`),
    };
  });

  return {
    defaultRoute: expectName(defaultRoute, 'routes.default'),
    routes,
  };
}

function parseHint(value: unknown, path: string): ProjectRouteHint | undefined {
  const record = expectMapping(value, path);
  const hint: { route?: string; model?: string } = {};

  if (Object.hasOwn(record, 'route')) {
    const route = record['route'];

    if (typeof route !== 'string')
      fail('invalid-catalog', `${path}.route must be a string`);
    if (route.trim() !== '')
      hint.route = route.trim();
  }

  if (Object.hasOwn(record, 'model')) {
    const model = record['model'];

    if (typeof model !== 'string')
      fail('invalid-catalog', `${path}.model must be a string`);
    if (model.trim() !== '')
      hint.model = model.trim();
  }

  if (hint.route === undefined && hint.model === undefined)
    return undefined;

  return hint;
}

function parseProjects(value: unknown): Record<string, ProjectRouteHint> {
  if (value === undefined)
    return {};

  const record = expectMapping(value, 'projects');
  const projects: Record<string, ProjectRouteHint> = {};

  for (const projectPath of Object.keys(record)) {
    const hint = parseHint(record[projectPath], `projects.${projectPath}`);

    if (hint)
      projects[projectPath] = hint;
  }

  return projects;
}

/**
 * Parse typed routes from a policy document.
 * Returns `undefined` when the document has no `routes` key.
 */
export function parseRouteCatalogYaml(yamlText: string): RoutePolicyDocument | undefined {
  let parsed: unknown;
  try {
    parsed = parseYaml(yamlText);
  } catch (err) {
    const message = err instanceof Error
      ? err.message
      : String(err);
    fail('invalid-catalog', `invalid YAML: ${message}`);
  }

  if (parsed == null)
    return undefined;

  const root = expectMapping(parsed, 'config');

  if (!Object.hasOwn(root, 'routes'))
    return undefined;

  return validateRoutePolicy({
    catalog: parseCatalog(root['routes']),
    projects: parseProjects(root['projects']),
  });
}
