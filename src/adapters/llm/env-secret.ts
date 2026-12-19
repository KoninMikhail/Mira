import { requireText } from './require-text.ts';
import type { SecretSource } from './secret-source.ts';

export function envSecret(name: string, env: NodeJS.ProcessEnv = process.env): SecretSource {
  return {
    read(): string {
      return requireText(env[name], name);
    },
  };
}
