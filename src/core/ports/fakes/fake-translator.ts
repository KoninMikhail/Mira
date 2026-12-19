import type { ReviewLocale } from '../../policy/types.ts';
import type { TranslationVars, Translator } from '../i18n/index.ts';

function translationId(locale: string, namespace: string, key: string): string {
  return `${locale}\u0000${namespace}\u0000${key}`;
}

function fillTemplate(template: string, vars: TranslationVars | undefined): string {
  if (!vars)
    return template;

  return template.replaceAll(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (match, name: string) => {
    const value = vars[name];
    return value === undefined
      ? match
      : String(value);
  });
}

/**
 * In-memory {@link Translator}. Missing keys throw so a test notices a typo
 * instead of publishing the key. `{{name}}` is filled from `vars`; plural
 * rules stay in the i18n adapter.
 */
export class FakeTranslator implements Translator {
  readonly #texts = new Map<string, string>();
  readonly #lists = new Map<string, readonly string[]>();

  setText(locale: ReviewLocale, namespace: string, key: string, value: string): this {
    this.#texts.set(translationId(locale, namespace, key), value);
    return this;
  }

  setList(locale: ReviewLocale, namespace: string, key: string, values: readonly string[]): this {
    this.#lists.set(translationId(locale, namespace, key), values);
    return this;
  }

  text(locale: ReviewLocale, namespace: string, key: string, vars?: TranslationVars): string {
    const value = this.#texts.get(translationId(locale, namespace, key));

    if (!value)
      throw new Error(`FakeTranslator: missing text ${locale}:${namespace}:${key}`);

    return fillTemplate(value, vars);
  }

  list(locale: ReviewLocale, namespace: string, key: string): readonly string[] {
    const value = this.#lists.get(translationId(locale, namespace, key));

    if (!value)
      throw new Error(`FakeTranslator: missing list ${locale}:${namespace}:${key}`);

    return value;
  }
}
