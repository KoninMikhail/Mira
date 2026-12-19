const MODEL_ERROR =
  /cannot use this model|rejected model|unknown model|model .* not (available|found)/i;
const NETWORK_ERROR = /timed out|econn|enotfound|econnreset|econnrefused|socks|network/i;
const AUTH_ERROR =
  /unauthorized|authentication|invalid api key|invalid user api key|api key is invalid|permission_denied|not available in your region|status code 401|status code 403/i;

export function classifyUnavailableMessage(
  message: string,
): 'auth' | 'model' | 'network' | 'output' {
  if (MODEL_ERROR.test(message))
    return 'model';
  if (NETWORK_ERROR.test(message))
    return 'network';
  if (AUTH_ERROR.test(message))
    return 'auth';

  return 'output';
}
