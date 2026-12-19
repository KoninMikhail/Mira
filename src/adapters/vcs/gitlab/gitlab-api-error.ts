/** Raised when GitLab returns a non-2xx response. Carries status + body for diagnostics. */
export class GitLabApiError extends Error {
  readonly status: number;
  readonly url: string;
  readonly body: string;

  constructor(status: number, url: string, body: string) {
    super(`GitLab API request failed: HTTP ${String(status)} for ${url}`);
    this.name = 'GitLabApiError';
    this.status = status;
    this.url = url;
    this.body = body;
  }
}
