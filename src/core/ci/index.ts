export {
  CI_FAILURE_JOB_CAP,
  CI_GRACE_MS,
  CI_RETRY_MS,
  CI_TRACE_MAX_CHARS,
  CI_WAIT_TIMEOUT_MS,
} from './constants.ts';
export { excerptTrace, loadCiFailures, requiredBlockingFailures } from './failures/index.ts';
export { ciContextForKind, ciOutcomeMayChange, foldCiIntoPromptVersion } from './outcome/index.ts';
export {
  classifyRequiredCi,
  isExplicitReview,
  isOptionalManualJob,
  resolvePresenceKind,
  skipsCiWait,
} from './presence/index.ts';
export type { PresenceKind } from './types.ts';
export { readiness, type Readiness } from './readiness.ts';
export type { RequiredCiStatus, ResolvePresenceKindInput } from './presence/index.ts';
