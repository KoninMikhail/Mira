/**
 * Locale catalogs live outside `src`, in `<repo>/locales/<lng>/*.json`.
 * `MIRA_LOCALES_DIR` replaces that directory. A missing file in the override
 * falls back to the copy shipped with the image.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { bundledLocalesDir } from './bundled-locales-dir.ts';
import { overrideDir } from './override-dir.ts';

/** Read `<locale>/<name>.json`, preferring an override file when it exists. */
export function readLocaleFile<T>(locale: string, name: string): T {
  const relative = path.join(locale, `${name}.json`);
  const override = overrideDir();
  const custom = override === undefined
    ? undefined
    : path.join(override, relative);
  const bundled = path.join(bundledLocalesDir(), relative);
  const file = custom !== undefined && existsSync(custom)
    ? custom
    : bundled;
  return JSON.parse(readFileSync(file, 'utf8')) as T;
}
