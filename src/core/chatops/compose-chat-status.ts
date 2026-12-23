/**
 * ChatOps status copy: queued ack, ignore confirmation, done line, and error.
 * Strings live in `locales/<lng>/chatops.json`.
 */
import type { ReviewLocale } from '../policy/index.ts';
import type { Translator } from '../ports/index.ts';
import { pickOne } from '../presence/index.ts';
import type { ChatErrorKind } from './chat-error-kind.ts';
import { modelFamilyLabel } from './model-family-label.ts';

export type ChatQueuedKind = 'reply' | 'review' | 'rewrite';
export type ChatDoneKind = 'review' | 'rewrite';

export type ChatStatusCopy =
  | { kind: 'queued'; task: ChatQueuedKind; model: string }
  | { kind: 'ignore' }
  | { kind: 'already-running' }
  | { kind: 'done'; task: ChatDoneKind }
  | { kind: 'error'; error: ChatErrorKind; model: string };

function modelName(translator: Translator, locale: ReviewLocale, model: string): string {
  return modelFamilyLabel(model) ?? translator.text(locale, 'chatops', 'modelFallback');
}

function pickLine(
  translator: Translator,
  locale: ReviewLocale,
  key: string,
  random: () => number,
): string {
  return pickOne(translator.list(locale, 'chatops', key), random);
}

function withModel(line: string, model: string): string {
  return line.replaceAll('{{model}}', model);
}

/** Picks one localized ChatOps status line and fills the model family name. */
export function composeChatStatus(
  translator: Translator,
  copy: ChatStatusCopy,
  locale: ReviewLocale = 'ru',
  random: () => number = Math.random,
): string {
  if (copy.kind === 'queued') {
    const line = pickLine(translator, locale, `queued.${copy.task}`, random);
    return withModel(line, modelName(translator, locale, copy.model));
  }

  if (copy.kind === 'ignore')
    return pickLine(translator, locale, 'ignore', random);

  if (copy.kind === 'already-running')
    return pickLine(translator, locale, 'alreadyRunning', random);

  if (copy.kind === 'done')
    return pickLine(translator, locale, `done.${copy.task}`, random);

  const body = withModel(
    pickLine(translator, locale, `error.${copy.error}`, random),
    modelName(translator, locale, copy.model),
  );
  return `${body}\n\n${translator.text(locale, 'chatops', 'errorFooter')}`;
}
