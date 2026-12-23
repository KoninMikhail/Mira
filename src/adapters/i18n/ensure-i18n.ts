import i18next from 'i18next';

import type { ReviewLocale } from '../../core/policy/index.ts';
import { readLocaleFile } from './read-locale-file.ts';

type Bundle = Record<string, unknown>;

const NAMESPACES = ['publisher', 'presence', 'unavailable', 'chatops'] as const;

let ready = false;

export function ensureI18n(): void {
  if (ready)
    return;

  const resources: Record<ReviewLocale, Record<string, Bundle>> = {
    ru: {},
    en: {},
  };
  for (const locale of ['ru', 'en'] as const)
    for (const ns of NAMESPACES) resources[locale][ns] = readLocaleFile<Bundle>(locale, ns);

  i18next.init({
    lng: 'ru',
    fallbackLng: 'ru',
    resources,
    interpolation: { escapeValue: false },
  });
  ready = true;
}
