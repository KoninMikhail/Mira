/** In-process OpenAI-compatible fetch. No sockets. Replies are consumed in order. */
import { isPresent } from '../../../shared/lib/guards/index.ts';
import type { FakeReply } from './fake-reply.ts';
import type { RecordedRequest } from './recorded-request.ts';

function abortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

type FetchInput = Parameters<typeof fetch>[0];

function presentSignal(signal: AbortSignal | null | undefined): AbortSignal | undefined {
  if (signal instanceof AbortSignal)
    return signal;
  return undefined;
}

function requestUrl(input: FetchInput): string {
  if (typeof input === 'string')
    return input;
  if (input instanceof URL)
    return input.href;
  return input.url;
}

function headerRecord(headers: Headers): Record<string, string> {
  const record: Record<string, string> = {};
  headers.forEach((value, key) => {
    record[key] = value;
  });
  return record;
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseBody(body: RequestInit['body']): Record<string, unknown> {
  const parsed: unknown = JSON.parse(String(body));
  if (isJsonObject(parsed))
    return parsed;
  throw new Error('OpenAiFake: request body must be a JSON object');
}

function waitForAbort(signal: AbortSignal | undefined): Promise<void> {
  if (!isPresent(signal))
    return new Promise(() => {});
  if (signal.aborted)
    return Promise.resolve();
  return new Promise((resolve) => {
    signal.addEventListener(
      'abort',
      () => {
        resolve();
      },
      { once: true },
    );
  });
}

function delay(ms: number, signal: AbortSignal | undefined): Promise<void> {
  if (signal?.aborted)
    return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort(): void {
      clearTimeout(timer);
      reject(abortError());
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export class OpenAiFake {
  readonly requests: RecordedRequest[] = [];
  readonly fetch: typeof fetch;
  readonly #replies: readonly FakeReply[];
  #next = 0;

  constructor(replies: FakeReply[]) {
    this.#replies = replies;
    this.fetch = (input, init) => this.#send(input, init);
  }

  async #send(input: FetchInput, init?: RequestInit): Promise<Response> {
    const headers = new Headers(init?.headers);
    this.requests.push({
      url: requestUrl(input),
      method: init?.method ?? 'GET',
      headers: headerRecord(headers),
      body: parseBody(init?.body),
    });
    const reply = this.#replies[this.#next];
    this.#next += 1;
    if (!isPresent(reply))
      throw new Error('OpenAiFake: no reply left');
    await this.#honor(reply, presentSignal(init?.signal));
    return new Response(JSON.stringify(reply.body), {
      status: reply.status,
      headers: { 'content-type': 'application/json' },
    });
  }

  async #honor(reply: FakeReply, signal: AbortSignal | undefined): Promise<void> {
    if (reply.hang === true) {
      await waitForAbort(signal);
      throw abortError();
    }
    if (signal?.aborted)
      throw abortError();
    const delayMs = reply.delayMs;
    if (isPresent(delayMs) && delayMs > 0)
      await delay(delayMs, signal);
    if (signal?.aborted)
      throw abortError();
  }
}
