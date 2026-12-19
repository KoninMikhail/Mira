import type { RepoWorkspace } from '../ports/index.ts';

export class FakeWorkspace implements RepoWorkspace {
  readonly dir: string;
  readonly headSha: string;
  disposed = 0;
  lastRulesMaxBytes: number | undefined = undefined;
  readonly #diff: string;
  readonly #rules: string;

  constructor(options?: { dir?: string; headSha?: string; diff?: string; rules?: string }) {
    this.dir = options?.dir ?? '/tmp/fake-workspace';
    this.headSha = options?.headSha ?? 'a'.repeat(40);
    this.#diff = options?.diff ?? '';
    this.#rules = options?.rules ?? '';
  }

  diff(): Promise<string> {
    return Promise.resolve(this.#diff);
  }

  readRules(maxBytes: number): Promise<string> {
    this.lastRulesMaxBytes = maxBytes;
    return Promise.resolve(this.#rules);
  }

  async dispose(): Promise<void> {
    this.disposed += 1;
  }
}
