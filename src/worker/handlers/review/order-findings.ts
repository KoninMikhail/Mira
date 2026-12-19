import type { Finding } from '../../../contracts/worker/index.ts';
import { orderByFinding } from './order.ts';

/** Order findings by severity, path, then start line. Does not mutate `findings`. */
export function orderFindings(findings: readonly Finding[]): Finding[] {
  return orderByFinding(findings, (finding) => finding);
}
