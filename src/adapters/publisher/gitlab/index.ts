/** Barrel for the idempotent GitLab MR publisher. */
export { FINDING_MARKER_RE, SUMMARY_MARKER, findingMarker } from '../../../core/chatops/index.ts';
export { countBySeverity } from '../count-by-severity.ts';
export { fingerprintFromDiscussion } from './fingerprint-from-discussion.ts';
export { GitLabPublisher } from './gitlab-publisher.ts';
export type { GitLabPublisherLogger, GitLabPublisherOptions } from './gitlab-publisher.ts';
