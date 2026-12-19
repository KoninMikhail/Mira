import { isExplicitReview } from '../ci/index.ts';
import type { ReviewJob } from '../domain/index.ts';
import type { ReviewKey } from '../ports/index.ts';

export function reviewCommandId(key: ReviewKey, job: ReviewJob): string {
  const id = `review:${key.projectId}:${String(key.mrIid)}:${key.headSha}:${key.promptVersion}`;
  const explicit = isExplicitReview(job.trigger);
  if (explicit)
    return `${id}:${job.enqueuedAt}`;
  return id;
}
