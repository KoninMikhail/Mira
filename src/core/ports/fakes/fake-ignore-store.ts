import type { IgnoreStore } from '../state/index.ts';

/** In-memory `IgnoreStore` keyed by `(project, mr)`. */
export class FakeIgnoreStore implements IgnoreStore {
  private readonly muted = new Map<string, Set<string>>();

  private mrKey(projectId: string, mrIid: number): string {
    return `${projectId}\u0000${String(mrIid)}`;
  }

  ignore(projectId: string, mrIid: number, fingerprint: string): Promise<void> {
    const key = this.mrKey(projectId, mrIid);
    const set = this.muted.get(key) ?? new Set<string>();
    set.add(fingerprint);
    this.muted.set(key, set);
    return Promise.resolve();
  }

  unignore(projectId: string, mrIid: number, fingerprint: string): Promise<void> {
    this.muted.get(this.mrKey(projectId, mrIid))?.delete(fingerprint);
    return Promise.resolve();
  }

  ignored(projectId: string, mrIid: number): Promise<Set<string>> {
    return Promise.resolve(new Set(this.muted.get(this.mrKey(projectId, mrIid)) ?? []));
  }
}
