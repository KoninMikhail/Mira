import { secretFromEnv } from '../../adapters/llm/secret.ts';
import { GitWorkspaceProvider } from '../../adapters/workspace/git/index.ts';
import type { WorkerConfig } from '../../config/worker.ts';
import { isPresent } from '../../shared/lib/guards/index.ts';
import type { WorkspaceProvider } from '../../worker/ports/index.ts';

export function createWorkspaceProvider(
  config: WorkerConfig,
  env?: NodeJS.ProcessEnv,
): WorkspaceProvider {
  const mirror = isPresent(config.mirrorCacheDir)
    ? { mirrorCacheDir: config.mirrorCacheDir }
    : {};
  return new GitWorkspaceProvider({
    root: config.workspaceRoot,
    mode: config.checkout,
    ...mirror,
    credential: {
      username: config.gitUsername,
      token: secretFromEnv(config.gitTokenEnv, env),
    },
    env: isPresent(env)
      ? env
      : {},
  });
}
