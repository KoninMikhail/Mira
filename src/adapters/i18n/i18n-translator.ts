/**
 * I18next catalogs for bot chrome. Strings are JSON files under `locales/`
 * (or `MIRA_LOCALES_DIR`). The first {@link I18nTranslator} call loads them.
 *
 * This is the {@link Translator} adapter. `core` does not import this module.
 */
import i18next from 'i18next';

import type { ReviewLocale } from '../../core/policy/index.ts';
import type { TranslationVars, Translator } from '../../core/ports/index.ts';
import { ensureI18n } from './ensure-i18n.ts';

/** I18next-backed {@link Translator}. Catalogs load on the first call. */
export class I18nTranslator implements Translator {
  text(locale: ReviewLocale, namespace: string, key: string, vars?: TranslationVars): string {
    ensureI18n();
    const value = i18next.t(key, { lng: locale, ns: namespace, ...vars });
    return typeof value === 'string'
      ? value
      : String(value);
  }

  list(locale: ReviewLocale, namespace: string, key: string): readonly string[] {
    ensureI18n();
    const value: unknown = i18next.t(key, { lng: locale, ns: namespace, returnObjects: true });

    if (!Array.isArray(value) || value.some((item) => typeof item !== 'string'))
      throw new Error(`i18n ${locale}:${namespace}:${key} is not a string list`);

    return value;
  }
}
