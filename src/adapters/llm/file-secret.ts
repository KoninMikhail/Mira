import { readFileSync } from 'node:fs';

import { requireText } from './require-text.ts';
import type { SecretSource } from './secret-source.ts';

export function fileSecret(path: string, label: string): SecretSource {
  return {
    read(): string {
      let raw: string;
      try {
        raw = readFileSync(path, 'utf8');
      } catch (error) {
        const detail = error instanceof Error
          ? error.message
          : String(error);
        throw new Error(`${label}: ${detail}`);
      }
      return requireText(raw, label);
    },
  };
}
