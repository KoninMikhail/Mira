export interface GitLabClientConfig {
  /** Instance base URL, e.g. `https://gitlab.example.com` (no trailing `/api/v4`). */
  baseUrl: string;
  /** Personal/bot access token sent as the `PRIVATE-TOKEN` header. */
  token: string;
}

export interface GitLabClientOptions {
  /** Injectable `fetch` (defaults to the global). Used to mock the network in tests. */
  fetch?: typeof fetch;
  /** Page size for paginated requests. */
  perPage?: number;
  /**
   * Injectable sleep for rate-limit backoff (defaults to real `setTimeout`).
   * Tests should pass a no-op to avoid delays.
   */
  sleep?: (ms: number) => Promise<void>;
}
