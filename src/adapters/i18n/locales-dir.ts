import { bundledLocalesDir } from './bundled-locales-dir.ts';
import { overrideDir } from './override-dir.ts';

/** Directory actually used: the override when set, otherwise the shipped catalogs. */
export function localesDir(): string {
  return overrideDir() ?? bundledLocalesDir();
}
