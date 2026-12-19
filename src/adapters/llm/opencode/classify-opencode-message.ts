import { isPresent } from '../../../shared/lib/guards/index.ts';
import type { LlmErrorCode } from '../../../worker/ports/llm.ts';

const MODEL_ERROR =
  /cannot use this model|rejected model|unknown model|model .* not (available|found)/i;
const NETWORK_ERROR = /timed out|econn|enotfound|econnreset|econnrefused|socks|network/i;
const AUTH_ERROR =
  /unauthorized|authentication|invalid api key|invalid user api key|api key is invalid|permission_denied|not available in your region|status code 401|status code 403/i;

const MODEL_EXTRA = /model not found|unknown provider/i;
const RATE = /rate.?limit|too many requests|\b429\b|quota/i;
const AUTH_EXTRA = /\b40[13]\b|api key/i;
const REFUSED = /content.?(policy|filter)/i;
const TRUNCATED = /output limit|cut off|truncat/i;
const TIMEOUT = /timed? ?out|timeout/i;
const NETWORK_EXTRA = /\b5\d\d\b|internal server error|overloaded|bad gateway|unavailable/i;

function matches(message: string, pattern: RegExp, extra?: RegExp): boolean {
  if (pattern.test(message))
    return true;
  return isPresent(extra) && extra.test(message);
}

export function classifyOpenCodeMessage(message: string): { code: LlmErrorCode; prefix: string } {
  if (matches(message, MODEL_ERROR, MODEL_EXTRA))
    return { code: 'model', prefix: 'LLM request failed' };
  if (matches(message, RATE))
    return { code: 'rate-limit', prefix: 'LLM request failed' };
  if (matches(message, AUTH_ERROR, AUTH_EXTRA))
    return { code: 'auth', prefix: 'LLM rejected api key' };
  if (matches(message, REFUSED))
    return { code: 'refused', prefix: 'LLM refused the request' };
  if (matches(message, TRUNCATED))
    return { code: 'truncated', prefix: 'LLM output truncated' };
  if (matches(message, TIMEOUT))
    return { code: 'timeout', prefix: 'LLM request timed out' };
  if (matches(message, NETWORK_ERROR, NETWORK_EXTRA))
    return { code: 'network', prefix: 'LLM request failed' };
  return { code: 'internal', prefix: 'LLM request failed' };
}
