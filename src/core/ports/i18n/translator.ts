import type { ReviewLocale } from '../../policy/types.ts';
import type { TranslationVars } from './translation-vars.ts';

/**
 * Fixed bot copy (presence lines, engine-down comments, publisher chrome).
 * Catalog files, `MIRA_LOCALES_DIR`, and i18next stay in the adapter.
 * `core` only asks for one string or a string list.
 */
export interface Translator {
  text(locale: ReviewLocale, namespace: string, key: string, vars?: TranslationVars): string;
  /** String list at `key`. The adapter throws when the catalog value is not one. */
  list(locale: ReviewLocale, namespace: string, key: string): readonly string[];
}
