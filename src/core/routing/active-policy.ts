/**
 * Holds the active route policy. A reload replaces it only after the next
 * document validates; pinned envelopes already built are not rewritten.
 */
import { validateRoutePolicy } from './policy-document.ts';
import type { ProjectRouteHint, RoutePolicyDocument } from './types.ts';

const EMPTY_HINT: ProjectRouteHint = Object.freeze({});

export class ActiveRoutePolicy {
  #current: RoutePolicyDocument;

  constructor(initial: RoutePolicyDocument) {
    this.#current = validateRoutePolicy(initial);
  }

  /** Frozen document currently in effect. */
  current(): RoutePolicyDocument {
    return this.#current;
  }

  /** Project hint, or an empty hint when the project has no override. */
  hintFor(projectPath: string): ProjectRouteHint {
    return this.#current.projects[projectPath] ?? EMPTY_HINT;
  }

  /**
   * Swap in `next` only when the whole document is valid.
   * On failure the previous document stays current.
   */
  reload(next: RoutePolicyDocument): void {
    const validated = validateRoutePolicy(next);
    this.#current = validated;
  }
}
