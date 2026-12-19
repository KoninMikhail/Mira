/** Project policy types, defaults, and merge/resolution. See docs/03-reference/policy-config.md §4. */
export { defaultProjectPolicy } from './defaults.ts';
export { mergeProjectPolicy } from './merge-project-policy.ts';
export { resolvePolicy } from './resolve-policy.ts';
export type {
  DecompositionPolicy,
  PolicyConfig,
  ProjectPolicy,
  ReviewLocale,
  ReviewOnPolicy,
  Strictness,
} from './types.ts';
