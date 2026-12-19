/**
 * Projects where the bot is a member at any level, from the last successful
 * reconcile listing. Keys are both the numeric id and `path_with_namespace`,
 * because webhook events carry either.
 */
import type { ProjectRef } from '../ports/index.ts';

export class MembershipCache {
  #keys: Set<string> | undefined;

  replace(projects: readonly ProjectRef[]): void {
    const keys = new Set<string>();
    for (const project of projects) {
      keys.add(String(project.id));
      keys.add(project.path);
    }
    this.#keys = keys;
  }

  /** `undefined` until the first successful listing. */
  isMember(projectKey: string): boolean | undefined {
    return this.#keys?.has(projectKey);
  }
}
