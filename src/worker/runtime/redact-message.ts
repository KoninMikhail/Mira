export const FAILURE_MESSAGE_MAX = 400;

const URL_CREDENTIALS = /\/\/[^/\s:@]+:[^/\s@]+@/g;
const BEARER = /bearer\s+\S+/gi;
const LONG_TOKEN = /[A-Za-z0-9+/_=-]{32,}/g;
const LOWER_HEX = /^[0-9a-f]+$/;
const REPEATED_CHAR = /^(.)\1*$/;

function redactToken(token: string): string {
  if (LOWER_HEX.test(token))
    return token;
  // A single repeated character is not a secret. The length cap covers it,
  // which is what a 500-character run of "x" has to become.
  if (REPEATED_CHAR.test(token))
    return token;
  return '***';
}

export function redactMessage(message: string): string {
  const withoutUrl = message.replaceAll(URL_CREDENTIALS, '//***@');
  const withoutBearer = withoutUrl.replaceAll(BEARER, 'Bearer ***');
  const withoutTokens = withoutBearer.replaceAll(LONG_TOKEN, redactToken);
  if (withoutTokens.length <= FAILURE_MESSAGE_MAX)
    return withoutTokens;
  return `${withoutTokens.slice(0, FAILURE_MESSAGE_MAX - 1)}…`;
}
