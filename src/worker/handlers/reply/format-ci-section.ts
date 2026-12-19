import type { CiContext } from '../../../contracts/worker/index.ts';
import { isPresent } from '../../../shared/lib/guards/index.ts';
import { ciFailuresText, ciStatusText } from '../../shared/index.ts';

/** CI block appended after the diff. Absent when the command did not send CI. */
export function formatCiSection(ci: CiContext | undefined): string {
  if (!isPresent(ci))
    return '';

  return `\n\n# CI status\n${ciStatusText(ci)}\n${ciFailuresText(ci)}`;
}
