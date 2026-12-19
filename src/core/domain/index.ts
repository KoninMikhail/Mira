/**
 * Core domain types. These are framework- and integration-agnostic: `core`
 * knows nothing about GitLab or the model vendor, only about these types and the
 * ports in `../ports`.
 */

export type { JobKey } from './job-key.ts';
export type { ReviewJob } from './review-job.ts';
