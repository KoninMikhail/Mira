import { catalog } from './sample-catalog.ts';
import type { RoutePolicyDocument } from './types.ts';

export function document(projects: RoutePolicyDocument['projects'] = {}): RoutePolicyDocument {
  return { catalog: catalog(), projects };
}
