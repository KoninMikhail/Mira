import { fileURLToPath } from 'node:url';

/** Directory of the catalogs shipped in the repository / image. */
export function bundledLocalesDir(): string {
  return fileURLToPath(new URL('../../../locales', import.meta.url));
}
