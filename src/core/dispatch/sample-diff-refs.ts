/** Sample core inputs for dispatch tests. Not used at runtime. */
import type { DiffRefs } from '../ports/index.ts';
import { HEAD_SHA } from './sample-head-sha.ts';

export function sampleDiffRefs(): DiffRefs {
  return { baseSha: 'b'.repeat(40), startSha: 'c'.repeat(40), headSha: HEAD_SHA };
}
