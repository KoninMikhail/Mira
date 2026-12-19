/** Worker-local review units. `PromptMrView` is not declared here. */
import type { PromptMrView } from '../../shared/index.ts';

export interface ReviewUnitContext extends PromptMrView {
  diff: string;
}

export interface ReviewUnit {
  id: string;
  context: ReviewUnitContext;
}

export interface FileDiffSection {
  path: string;
  content: string;
}
