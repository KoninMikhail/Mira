/** CI status line shared by the review prompt and the reply handler. */
import type { CiContext } from '../../contracts/worker/index.ts';

export function ciStatusText(ci: CiContext | undefined): string {
  return ci?.status ?? 'unknown (CI was not read for this run)';
}
