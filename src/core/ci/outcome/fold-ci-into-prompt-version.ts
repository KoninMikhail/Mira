import type { PresenceKind } from '../types.ts';

/**
 * Fold the settled CI outcome into the idempotency prompt version so red→green
 * on the same SHA is a new review. Wait is never recorded.
 */
export function foldCiIntoPromptVersion(
  promptVersion: string,
  kind: PresenceKind | undefined,
): string {
  if (!kind || kind === 'wait')
    return promptVersion;

  return `${promptVersion}+ci.${kind}`;
}
