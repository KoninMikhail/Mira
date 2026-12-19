import { isPresent } from '../../shared/lib/guards/index.ts';
import type { OpenWorkspaceInput, RepoWorkspace, WorkspaceProvider } from '../ports/index.ts';
import { FakeWorkspace } from './fake-workspace.ts';

export class FakeWorkspaceProvider implements WorkspaceProvider {
  readonly opened: OpenWorkspaceInput[] = [];
  readonly workspace: FakeWorkspace;
  readonly #openError: Error | undefined;

  constructor(options?: { workspace?: FakeWorkspace; openError?: Error }) {
    this.workspace = options?.workspace ?? new FakeWorkspace();
    this.#openError = options?.openError;
  }

  async open(input: OpenWorkspaceInput): Promise<RepoWorkspace> {
    this.opened.push(input);
    if (isPresent(this.#openError))
      throw this.#openError;
    return this.workspace;
  }

  sweep(): Promise<number> {
    return Promise.resolve(0);
  }
}
