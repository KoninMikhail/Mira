import type { PresenceSnapshot } from '../ports/index.ts';
import { classifyRequiredCi, type RequiredCiStatus } from './presence/index.ts';

export interface Readiness {
  ci: RequiredCiStatus | 'unknown' | 'warning' | 'timeout';
  merge:
    | 'conflict'
    | 'need_rebase'
    | 'checking'
    | 'mergeable'
    | 'discussions_not_resolved'
    | 'not_approved'
    | 'ci_must_pass'
    | 'ci_still_running'
    | 'other';
  passed: number;
  total: number;
  warnings: number;
  canApprove: boolean;
}

function mergeState(snapshot: PresenceSnapshot): Readiness['merge'] {
  if (snapshot.hasConflicts || snapshot.mergeStatus === 'conflict')
    return 'conflict';
  switch (snapshot.mergeStatus) {
    case 'need_rebase':
    case 'mergeable':
    case 'discussions_not_resolved':
    case 'not_approved':
    case 'ci_must_pass':
    case 'ci_still_running': {
      return snapshot.mergeStatus;
    }
    case undefined:
    case 'checking':
    case 'unchecked':
    case 'preparing': {
      return 'checking';
    }
    default: {
      return 'other';
    }
  }
}

/** Independent of the model verdict and the worker's four CI evidence categories. */
export function readiness(snapshot: PresenceSnapshot, timedOut = false): Readiness {
  const required = snapshot.jobs.filter((job) => !job.allowFailure && job.status !== 'skipped');
  const warnings = snapshot.jobs.filter(
    (job) => job.allowFailure && job.status === 'failed',
  ).length;
  const raw = classifyRequiredCi(snapshot.jobs, snapshot.pipelineStatus);
  let ci: Readiness['ci'] = raw;
  if (snapshot.ciUnavailable)
    ci = 'unknown';
  else if (raw === 'running' && timedOut)
    ci = 'timeout';
  else if (warnings > 0 && ['green', 'none'].includes(raw))
    ci = 'warning';
  const merge = mergeState(snapshot);
  const ciAllows = ['green', 'warning', 'none'].includes(ci);
  const mergeAllows = ['mergeable', 'not_approved', 'discussions_not_resolved'].includes(merge);
  const open = !snapshot.state || snapshot.state === 'opened';
  const canApprove = open && !snapshot.draft && ciAllows && mergeAllows;
  return {
    ci,
    merge,
    warnings,
    canApprove,
    passed: required.filter((job) => job.status === 'success').length,
    total: required.length,
  };
}
