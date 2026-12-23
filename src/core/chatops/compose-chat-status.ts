/**
 * ChatOps status copy: queued ack, ignore confirmation, done line, and error.
 * Strings live in `locales/<lng>/chatops.json`.
 */
import type { ReviewLocale } from '../policy/index.ts';
import type { Translator } from '../ports/index.ts';
import { pickOne } from '../presence/index.ts';
import type { ChatErrorKind } from './chat-error-kind.ts';
import { SHORT_SHA_LENGTH } from './constants.ts';
import { modelFamilyLabel } from './model-family-label.ts';

export type ChatQueuedKind = 'reply' | 'review' | 'rewrite';
export type ChatDoneKind = 'review' | 'rewrite';

export interface ChatStatusReview {
  createdAt: string;
  headSha: string;
  verdict: string;
}

export type ChatStatusCopy =
  | { kind: 'queued'; task: ChatQueuedKind; model: string }
  | { kind: 'ignore' }
  | { kind: 'unignore' }
  | { kind: 'help' }
  | { kind: 'unknown' }
  | { kind: 'status'; running: number; lastReview: ChatStatusReview | undefined }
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

function composeStatus(
  translator: Translator,
  locale: ReviewLocale,
  copy: Extract<ChatStatusCopy, { kind: 'status' }>,
): string {
  const running =
    copy.running === 0
      ? translator.text(locale, 'chatops', 'status.idle')
      : translator.text(locale, 'chatops', 'status.running', { count: copy.running });
  const review = !copy.lastReview
    ? translator.text(locale, 'chatops', 'status.noReview')
    : translator.text(locale, 'chatops', 'status.lastReview', {
        createdAt: copy.lastReview.createdAt,
        headSha: copy.lastReview.headSha.slice(0, SHORT_SHA_LENGTH),
        verdict: copy.lastReview.verdict,
      });
  return `${running}\n${review}`;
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

  if (copy.kind === 'unignore')
    return pickLine(translator, locale, 'unignore', random);

  if (copy.kind === 'help')
    return translator.text(locale, 'chatops', 'help');

  if (copy.kind === 'unknown') {
    const line = pickLine(translator, locale, 'unknown', random);
    return `${line}\n\n${translator.text(locale, 'chatops', 'unknownHint')}`;
  }

  if (copy.kind === 'status')
    return composeStatus(translator, locale, copy);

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
