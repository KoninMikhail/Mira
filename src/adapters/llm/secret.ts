import { isPresent } from '../../shared/lib/guards/index.ts';
import { envSecret } from './env-secret.ts';
import { fileSecret } from './file-secret.ts';
import type { SecretSource } from './secret-source.ts';

export function secretFromEnv(name: string, env: NodeJS.ProcessEnv = process.env): SecretSource {
  const fileKey = `${name}_FILE`;
  const filePath = env[fileKey];
  if (isPresent(filePath))
    return fileSecret(filePath, fileKey);
  const direct = env[name];
  if (isPresent(direct))
    return envSecret(name, env);
  throw new Error(`${name} or ${fileKey} is required`);
}
