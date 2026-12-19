/**
 * Verify the GitLab shared secret header. When `secret` is an empty string,
 * verification is disabled and this always returns true.
 */
export function verifyToken(token: string | undefined, secret: string): boolean {
  if (secret === '')
    return true;

  if (token === undefined)
    return false;

  if (token.length !== secret.length)
    return false;

  let mismatch = 0;
  for (let i = 0; i < secret.length; i += 1) mismatch |= token.charCodeAt(i) ^ secret.charCodeAt(i);

  return mismatch === 0;
}
